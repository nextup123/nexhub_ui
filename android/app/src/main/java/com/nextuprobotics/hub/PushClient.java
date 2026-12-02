package com.nextuprobotics.hub;

import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Message;
import android.os.Messenger;
import android.os.Parcel;
import android.util.Base64;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Signs this phone up for push notifications with Firebase Cloud Messaging, without the Firebase
 * libraries (they cannot be added to this build). It does what the Firebase SDK does, in two steps:
 *
 * 1. Firebase Installations (one HTTPS call): an id for this install of the app and a short-lived
 *    key that proves it belongs to the Firebase project (public settings from the hub's /push/config).
 * 2. Google Play services (already on the phone, and already connected to Google all the time) is
 *    asked for a push token for that project. Messages sent to that token are delivered to
 *    {@link PushReceiver} even when the app is closed.
 *
 * The token is kept and asked for again once a week or when the app or the project changes.
 */
final class PushClient {
    interface Done { void done(String token, String error); }

    static final String GMS = "com.google.android.gms";
    private static final String FIS = "https://firebaseinstallations.googleapis.com/v1/projects/";
    private static final String SDK = "a:18.0.0";
    private static final long WEEK = 7L * 24 * 3600 * 1000;
    private static final Pattern ID_PREFIX = Pattern.compile("^\\|ID\\|[^|]*\\|:?(.*)$", Pattern.DOTALL);

    private PushClient() { }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("nx_push", Context.MODE_PRIVATE); }

    static void register(final Context ctx, final String configJson, final Done cb) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                String token = null;
                String error = null;
                try {
                    token = registerNow(ctx.getApplicationContext(), new JSONObject(configJson));
                } catch (Exception e) {
                    error = e.getMessage() == null ? e.toString() : e.getMessage();
                }
                SharedPreferences.Editor ed = prefs(ctx).edit().putLong("lastTry", System.currentTimeMillis());
                if (error != null) ed.putString("error", error); else ed.remove("error");
                ed.apply();
                cb.done(token, error);
            }
        }, "nx-push-register").start();
    }

    static String status(Context ctx) {
        SharedPreferences p = prefs(ctx);
        try {
            JSONObject o = new JSONObject();
            o.put("registered", p.getString("token", null) != null);
            if (p.getString("error", null) != null) o.put("error", p.getString("error", null));
            o.put("since", p.getLong("tokenAt", 0));
            return o.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    private static String registerNow(Context ctx, JSONObject cfg) throws Exception {
        String projectId = cfg.getString("projectId");
        String senderId = cfg.getString("senderId");
        String appId = cfg.getString("appId");
        String apiKey = cfg.getString("apiKey");
        int gmsVersion = gmsVersion(ctx);
        if (gmsVersion <= 0) throw new Exception("Google Play services is not on this phone, so push notifications cannot work here");

        SharedPreferences p = prefs(ctx);
        int appVersion = appVersionCode(ctx);
        String forWhat = appId + "|" + senderId + "|" + appVersion;
        String saved = p.getString("token", null);
        if (saved != null && forWhat.equals(p.getString("tokenFor", "")) && System.currentTimeMillis() - p.getLong("tokenAt", 0) < WEEK) {
            return saved;
        }
        if (!appId.equals(p.getString("appId", ""))) {
            // Another Firebase project: start again with a new installation.
            p.edit().clear().putString("appId", appId).apply();
        }

        String[] fis = installation(ctx, projectId, appId, apiKey);
        String fid = fis[0];
        String auth = fis[1];

        Bundle extras = new Bundle();
        extras.putString("scope", "*");
        extras.putString("sender", senderId);
        extras.putString("subtype", senderId);
        extras.putString("gmp_app_id", appId);
        extras.putString("gmsv", Integer.toString(gmsVersion));
        extras.putString("osv", Integer.toString(Build.VERSION.SDK_INT));
        extras.putString("app_ver", Integer.toString(appVersion));
        extras.putString("app_ver_name", appVersionName(ctx));
        extras.putString("firebase-app-name-hash", b64(MessageDigest.getInstance("SHA-1").digest("[DEFAULT]".getBytes("UTF-8"))));
        extras.putString("Goog-Firebase-Installations-Auth", auth);
        extras.putString("appid", fid);
        extras.putString("cliv", "fcm-24.1.0");

        Bundle answer = askPlayServices(ctx, extras);
        String token = answer == null ? null : answer.getString("registration_id");
        if (token == null && answer != null && answer.getString("unregistered") != null) token = null;
        if (token == null) {
            String err = answer == null ? "SERVICE_NOT_AVAILABLE" : answer.getString("error", "no token");
            if (err.contains("FIS_AUTH_ERROR") || err.contains("AUTHENTICATION_FAILED")) p.edit().remove("fisAuth").apply();
            throw new Exception("Google Play services said: " + err);
        }
        Matcher m = ID_PREFIX.matcher(token);
        if (m.matches()) token = m.group(1);
        if (token.startsWith("RST") || token.length() < 20) throw new Exception("Google Play services asked to reset (" + token + "); try again");
        p.edit().putString("token", token).putString("tokenFor", forWhat).putLong("tokenAt", System.currentTimeMillis()).apply();
        return token;
    }

    // ---- 1. Firebase Installations ----

    /** Returns { fid, authToken }, making or refreshing them as needed. */
    private static String[] installation(Context ctx, String projectId, String appId, String apiKey) throws Exception {
        SharedPreferences p = prefs(ctx);
        String fid = p.getString("fid", null);
        String refresh = p.getString("fisRefresh", null);
        String auth = p.getString("fisAuth", null);
        long until = p.getLong("fisAuthUntil", 0);
        if (fid != null && auth != null && until > System.currentTimeMillis() + 3600000L) return new String[]{fid, auth};

        if (fid != null && refresh != null) {
            JSONObject body = new JSONObject().put("installation", new JSONObject().put("sdkVersion", SDK));
            Object[] r = http(FIS + projectId + "/installations/" + fid + "/authTokens:generate", body, apiKey, ctx, "FIS_v2 " + refresh);
            int code = (Integer) r[0];
            if (code == 200) {
                JSONObject o = (JSONObject) r[1];
                saveAuth(p, fid, refresh, o);
                return new String[]{fid, o.getString("token")};
            }
            if (code != 401 && code != 404) throw new Exception("Firebase installations answered " + code + ": " + r[2]);
            // Unknown or revoked: make a new one below.
        }
        String newFid = newFid();
        JSONObject body = new JSONObject().put("fid", newFid).put("appId", appId).put("authVersion", "FIS_v2").put("sdkVersion", SDK);
        Object[] r = http(FIS + projectId + "/installations", body, apiKey, ctx, null);
        int code = (Integer) r[0];
        if (code != 200) {
            String hint = code == 403 ? " (the API key may be restricted: in Google Cloud, allow this app's package name and SHA-1, or remove the app restriction)" : "";
            throw new Exception("Firebase installations answered " + code + hint + ": " + r[2]);
        }
        JSONObject o = (JSONObject) r[1];
        String gotFid = o.optString("fid", newFid);
        String gotRefresh = o.getString("refreshToken");
        JSONObject a = o.getJSONObject("authToken");
        saveAuth(p, gotFid, gotRefresh, a);
        return new String[]{gotFid, a.getString("token")};
    }

    private static void saveAuth(SharedPreferences p, String fid, String refresh, JSONObject token) throws Exception {
        long seconds = 3600;
        try { seconds = Long.parseLong(token.optString("expiresIn", "3600s").replace("s", "")); } catch (Exception ignored) { }
        p.edit().putString("fid", fid).putString("fisRefresh", refresh).putString("fisAuth", token.getString("token"))
                .putLong("fisAuthUntil", System.currentTimeMillis() + seconds * 1000L).apply();
    }

    /** A Firebase installation id: 22 characters of base64, starting with the 4 bits 0111. */
    private static String newFid() {
        byte[] b = new byte[17];
        new SecureRandom().nextBytes(b);
        b[0] = (byte) (0x70 | (b[0] & 0x0F));
        return b64(b).substring(0, 22);
    }

    /** { status, JSONObject or null, text } */
    private static Object[] http(String url, JSONObject body, String apiKey, Context ctx, String authorization) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setConnectTimeout(20000);
            c.setReadTimeout(20000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("Accept", "application/json");
            c.setRequestProperty("x-goog-api-key", apiKey);
            c.setRequestProperty("X-Android-Package", ctx.getPackageName());
            String cert = certSha1(ctx);
            if (cert != null) c.setRequestProperty("X-Android-Cert", cert);
            if (authorization != null) c.setRequestProperty("Authorization", authorization);
            OutputStream out = c.getOutputStream();
            out.write(body.toString().getBytes("UTF-8"));
            out.close();
            int code = c.getResponseCode();
            InputStream in = code < 400 ? c.getInputStream() : c.getErrorStream();
            String text = in == null ? "" : read(in);
            JSONObject o = null;
            try { o = new JSONObject(text); } catch (Exception ignored) { }
            String msg = text;
            if (o != null && o.optJSONObject("error") != null) msg = o.optJSONObject("error").optString("message", text);
            return new Object[]{code, o, msg.length() > 300 ? msg.substring(0, 300) : msg};
        } finally {
            c.disconnect();
        }
    }

    private static String read(InputStream in) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
        in.close();
        return b.toString("UTF-8");
    }

    // ---- 2. Google Play services ----

    /**
     * Asks Play services for the token. First the way current versions answer (a bound service and
     * messages), then the older way (an intent with a reply address), in case the first is refused.
     */
    private static Bundle askPlayServices(final Context ctx, final Bundle extras) throws Exception {
        HandlerThread ht = new HandlerThread("nx-push-reply");
        ht.start();
        final LinkedBlockingQueue<Bundle> answers = new LinkedBlockingQueue<>();
        final Messenger reply = new Messenger(new Handler(ht.getLooper()) {
            @Override
            public void handleMessage(Message m) {
                if (m.obj instanceof Intent) {
                    Bundle e = ((Intent) m.obj).getExtras();
                    answers.offer(e == null ? new Bundle() : e);
                    return;
                }
                Bundle d = m.getData();
                if (d != null && d.getBoolean("unsupported", false)) {
                    Bundle u = new Bundle();
                    u.putString("nx_unsupported", "1");
                    answers.offer(u);
                    return;
                }
                if (d != null && d.getBoolean("ack", false)) return;
                Bundle inner = d == null ? null : d.getBundle("data");
                answers.offer(inner != null ? inner : (d == null ? new Bundle() : d));
            }
        });
        final int requestId = new SecureRandom().nextInt(1000000);
        String why = "";
        try {
            // 1. Bound service (what the Firebase SDK uses on Play services 12 and newer).
            final Intent bind = new Intent("com.google.android.c2dm.intent.REGISTER").setPackage(GMS);
            ServiceConnection conn = new ServiceConnection() {
                @Override
                public void onServiceConnected(ComponentName name, IBinder binder) {
                    Message msg = Message.obtain();
                    msg.what = 1;
                    msg.arg1 = requestId;
                    msg.replyTo = reply;
                    Bundle wrap = new Bundle();
                    wrap.putBoolean("oneWay", false);
                    wrap.putString("pkg", ctx.getPackageName());
                    wrap.putBundle("data", extras);
                    msg.setData(wrap);
                    try {
                        String desc = binder.getInterfaceDescriptor();
                        if ("com.google.android.gms.iid.IMessengerCompat".equals(desc)) {
                            Parcel data = Parcel.obtain();
                            try {
                                data.writeInterfaceToken("com.google.android.gms.iid.IMessengerCompat");
                                data.writeInt(1);
                                msg.writeToParcel(data, 0);
                                binder.transact(1, data, null, IBinder.FLAG_ONEWAY);
                            } finally {
                                data.recycle();
                            }
                        } else {
                            new Messenger(binder).send(msg);
                        }
                    } catch (Exception e) {
                        Bundle err = new Bundle();
                        err.putString("nx_unsupported", "send failed: " + e);
                        answers.offer(err);
                    }
                }

                @Override
                public void onServiceDisconnected(ComponentName name) { }
            };
            boolean bound = false;
            try { bound = ctx.bindService(bind, conn, Context.BIND_AUTO_CREATE); } catch (SecurityException e) { why = e.toString(); }
            if (bound) {
                try {
                    Bundle a = answers.poll(30, TimeUnit.SECONDS);
                    if (a != null && a.getString("nx_unsupported") == null) return a;
                    why = a == null ? "no answer from the bound service" : a.getString("nx_unsupported");
                } finally {
                    try { ctx.unbindService(conn); } catch (Exception ignored) { }
                }
            } else if (why.isEmpty()) {
                why = "could not bind";
            }

            // 2. Intent with a reply Messenger (older Play services).
            Intent i = new Intent(Build.VERSION.SDK_INT >= 26 ? "com.google.iid.TOKEN_REQUEST" : "com.google.android.c2dm.intent.REGISTER").setPackage(GMS);
            i.putExtras(extras);
            i.putExtra("app", PendingIntent.getBroadcast(ctx, 0, new Intent().setPackage("com.google.example.invalidpackage"), PendingIntent.FLAG_IMMUTABLE));
            i.putExtra("kid", "|ID|" + requestId + "|");
            i.putExtra("google.messenger", reply);
            if (Build.VERSION.SDK_INT >= 26) ctx.sendBroadcast(i);
            else ctx.startService(i);
            Bundle a = answers.poll(30, TimeUnit.SECONDS);
            if (a == null && Build.VERSION.SDK_INT >= 26) {
                Intent s = new Intent(i).setAction("com.google.android.c2dm.intent.REGISTER");
                try { ctx.startService(s); } catch (Exception ignored) { }
                a = answers.poll(20, TimeUnit.SECONDS);
            }
            if (a == null) throw new Exception("Google Play services did not answer (" + why + ")");
            return a;
        } finally {
            ht.quitSafely();
        }
    }

    // ---- Small helpers ----

    static int gmsVersion(Context ctx) {
        try {
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(GMS, 0);
            return pi.versionCode;
        } catch (Exception e) {
            return 0;
        }
    }

    static int appVersionCode(Context ctx) {
        try { return ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionCode; } catch (Exception e) { return 0; }
    }

    static String appVersionName(Context ctx) {
        try { return ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionName; } catch (Exception e) { return ""; }
    }

    /** SHA-1 of the app's signing certificate, as Google's API keys expect it (hex, upper case). */
    @SuppressWarnings("deprecation")
    static String certSha1(Context ctx) {
        try {
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), PackageManager.GET_SIGNATURES);
            byte[] d = MessageDigest.getInstance("SHA-1").digest(pi.signatures[0].toByteArray());
            StringBuilder sb = new StringBuilder();
            for (byte x : d) sb.append(String.format("%02X", x));
            return sb.toString();
        } catch (Exception e) {
            return null;
        }
    }

    private static String b64(byte[] b) {
        return Base64.encodeToString(b, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
    }
}
