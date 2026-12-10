package com.nextuprobotics.hub;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;

import org.json.JSONArray;
import org.json.JSONObject;
import android.content.ActivityNotFoundException;

/**
 * What the dashboard can ask of the phone (window.NextupApp in src/native.js): save a file,
 * show a notification, colour the status bar. Only the app's own screens are ever loaded, and
 * nothing here reads data from the phone.
 */
public class Bridge {
    static final String CHANNEL = "alerts";
    private final MainActivity a;
    private final SharedPreferences prefs;

    Bridge(MainActivity activity) {
        a = activity;
        prefs = activity.getSharedPreferences("nx", Context.MODE_PRIVATE);
    }

    // ---- Files (CSV exports, import templates) ----

    /**
     * Print a PDF the hub made (the reimbursement form): Android's own print screen shows the pages and
     * offers every printer plus "Save as PDF". A copy also goes to Downloads. This does not depend on
     * which PDF viewer the phone has (some showed blank pages with a spinner).
     */
    @JavascriptInterface
    public void printPdf(String name, String base64) {
        final String clean = cleanName(name);
        final byte[] bytes;
        try { bytes = Base64.decode(base64, Base64.DEFAULT); } catch (Exception e) { toast("Could not print " + clean); return; }
        try { if (Build.VERSION.SDK_INT >= 29) writeDownload(clean, "application/pdf", bytes); } catch (Exception ignored) { /* printing still works */ }
        a.runOnUiThread(new Runnable() { @Override public void run() {
            try {
                PrintManager pm = (PrintManager) a.getSystemService(Context.PRINT_SERVICE);
                String job = clean.replaceAll("(?i)\\.pdf$", "");
                pm.print(job, new PrintDocumentAdapter() {
                    @Override
                    public void onLayout(PrintAttributes oldAttr, PrintAttributes newAttr, CancellationSignal cancel, LayoutResultCallback cb, Bundle extras) {
                        if (cancel.isCanceled()) { cb.onLayoutCancelled(); return; }
                        cb.onLayoutFinished(new PrintDocumentInfo.Builder(clean)
                            .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
                            .setPageCount(PrintDocumentInfo.PAGE_COUNT_UNKNOWN).build(), !newAttr.equals(oldAttr));
                    }
                    @Override
                    public void onWrite(PageRange[] pages, ParcelFileDescriptor dest, CancellationSignal cancel, WriteResultCallback cb) {
                        try (OutputStream out = new FileOutputStream(dest.getFileDescriptor())) {
                            out.write(bytes);
                            cb.onWriteFinished(new PageRange[] { PageRange.ALL_PAGES });
                        } catch (Exception e) {
                            cb.onWriteFailed(e.getMessage());
                        }
                    }
                }, new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
            } catch (Exception e) {
                toast("Could not open printing. The form is in Downloads: " + clean);
            }
        } });
    }

    /** Android 10+: write into Downloads and return its address. */
    private Uri writeDownload(String clean, String mime, byte[] bytes) throws Exception {
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, clean);
        v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        ContentResolver cr = a.getContentResolver();
        Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
        if (uri == null) throw new IllegalStateException("no uri");
        try (OutputStream out = cr.openOutputStream(uri)) {
            if (out == null) throw new IllegalStateException("no stream");
            out.write(bytes);
        }
        return uri;
    }

    @JavascriptInterface
    public void saveFile(String name, String mime, String base64) {
        final String clean = cleanName(name);
        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            if (Build.VERSION.SDK_INT >= 29) {
                Uri uri = writeDownload(clean, mime, bytes);
                toast("Saved to Downloads: " + clean);
                // Labels and the bill of materials open straight away (print from the PDF viewer).
                String n = clean.toLowerCase();
                if (n.endsWith(".pdf") || n.endsWith(".xlsx")) {
                    Intent view = new Intent(Intent.ACTION_VIEW);
                    view.setDataAndType(uri, mime);
                    view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    try { a.startActivity(view); } catch (Exception ignored) { /* no viewer: it is in Downloads */ }
                }
            } else {
                // Android 9 and older: offer it to another app (Drive, email, WhatsApp, Files…).
                File dir = new File(a.getCacheDir(), "shared");
                if (!dir.isDirectory() && !dir.mkdirs()) throw new IllegalStateException("no dir");
                File f = new File(dir, clean);
                try (FileOutputStream out = new FileOutputStream(f)) { out.write(bytes); }
                Uri uri = Uri.parse("content://" + FilesProvider.AUTHORITY + "/" + Uri.encode(clean));
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mime);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.setClipData(ClipData.newRawUri(clean, uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                a.startActivity(Intent.createChooser(send, clean));
            }
        } catch (Exception e) {
            toast("Could not save " + clean);
        }
    }

    static String cleanName(String name) {
        String n = name == null ? "" : name.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_").trim();
        if (n.isEmpty() || n.startsWith(".")) n = "nextup-file" + n;
        return n.length() > 120 ? n.substring(n.length() - 120) : n;
    }

    // ---- Client updates (hub 1.20): WhatsApp / email with photos, from the phone's own apps ----

    /** Writes the photos (JSON [{name, data}] in base64) to cache/shared and gives back their addresses. */
    private ArrayList<Uri> sharedPhotos(String photosJson) throws Exception {
        ArrayList<Uri> uris = new ArrayList<>();
        File dir = new File(a.getCacheDir(), "shared");
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IllegalStateException("no dir");
        // Photos shared earlier are cleared after a day.
        File[] old = dir.listFiles();
        long dayAgo = System.currentTimeMillis() - 24L * 3600 * 1000;
        if (old != null) for (File f : old) if (f.lastModified() < dayAgo) f.delete();
        JSONArray list = new JSONArray(photosJson == null || photosJson.isEmpty() ? "[]" : photosJson);
        for (int i = 0; i < list.length() && i < 10; i++) {
            JSONObject p = list.getJSONObject(i);
            String clean = cleanName(System.currentTimeMillis() + "-" + i + "-" + p.optString("name", "photo.jpg"));
            if (!clean.toLowerCase().matches(".*\\.(jpe?g|png|webp)$")) clean = clean + ".jpg";
            File f = new File(dir, clean);
            try (FileOutputStream out = new FileOutputStream(f)) { out.write(Base64.decode(p.getString("data"), Base64.DEFAULT)); }
            uris.add(Uri.parse("content://" + FilesProvider.AUTHORITY + "/" + Uri.encode(clean)));
        }
        return uris;
    }

    private static void attach(Intent send, ArrayList<Uri> uris, String text) {
        if (uris.size() == 1) {
            send.setAction(Intent.ACTION_SEND);
            send.putExtra(Intent.EXTRA_STREAM, uris.get(0));
        } else if (uris.size() > 1) {
            send.setAction(Intent.ACTION_SEND_MULTIPLE);
            send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
        } else {
            send.setAction(Intent.ACTION_SEND);
        }
        if (!uris.isEmpty()) {
            ClipData clip = ClipData.newRawUri("photo", uris.get(0));
            for (int i = 1; i < uris.size(); i++) clip.addItem(new ClipData.Item(uris.get(i)));
            send.setClipData(clip);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        }
        send.setType(uris.isEmpty() ? "text/plain" : "image/*");
        send.putExtra(Intent.EXTRA_TEXT, text == null ? "" : text);
    }

    /**
     * Opens WhatsApp (or WhatsApp Business) on this person's chat with the text and the photos, ready to send.
     * phone: country code + number, digits only. Returns "whatsapp", "business", "chooser" or "error".
     */
    @JavascriptInterface
    public String shareWhatsApp(String phone, String text, String photosJson) {
        try {
            ArrayList<Uri> uris = sharedPhotos(photosJson);
            String digits = phone == null ? "" : phone.replaceAll("\\D", "");
            String[][] apps = {{"com.whatsapp", "whatsapp"}, {"com.whatsapp.w4b", "business"}};
            for (String[] app : apps) {
                Intent send = new Intent();
                attach(send, uris, text);
                send.setPackage(app[0]);
                // Opens that chat directly (the number must be on WhatsApp); without it WhatsApp asks whom to send to.
                if (!digits.isEmpty()) send.putExtra("jid", digits + "@s.whatsapp.net");
                send.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try { a.startActivity(send); return app[1]; } catch (ActivityNotFoundException ignored) { /* try the next */ }
            }
            Intent send = new Intent();
            attach(send, uris, text);
            a.startActivity(Intent.createChooser(send, "Send update"));
            return "chooser";
        } catch (Exception e) {
            toast("Could not open WhatsApp");
            return "error";
        }
    }

    /** The phone's mail app (Gmail…) with the addresses, subject, text and photos attached. */
    @JavascriptInterface
    public String shareEmail(String toJson, String subject, String text, String photosJson) {
        try {
            ArrayList<Uri> uris = sharedPhotos(photosJson);
            JSONArray to = new JSONArray(toJson == null || toJson.isEmpty() ? "[]" : toJson);
            String[] emails = new String[to.length()];
            for (int i = 0; i < to.length(); i++) emails[i] = to.getString(i);
            Intent send = new Intent();
            attach(send, uris, text);
            if (uris.isEmpty()) send.setType("message/rfc822");
            send.putExtra(Intent.EXTRA_EMAIL, emails);
            send.putExtra(Intent.EXTRA_SUBJECT, subject == null ? "" : subject);
            a.startActivity(Intent.createChooser(send, "Send by email"));
            return "chooser";
        } catch (Exception e) {
            toast("Could not open the mail app");
            return "error";
        }
    }

    // ---- Copy (temporary passwords) ----

    @JavascriptInterface
    public void copy(String text) {
        android.content.ClipboardManager cm = (android.content.ClipboardManager) a.getSystemService(Context.CLIPBOARD_SERVICE);
        cm.setPrimaryClip(ClipData.newPlainText("Nextup", text == null ? "" : text));
        if (Build.VERSION.SDK_INT < 33) toast("Copied"); // Android 13+ shows its own message
    }

    // ---- Notifications ----

    @JavascriptInterface
    public String notificationPermission() {
        NotificationManager nm = (NotificationManager) a.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 33) {
            if (a.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
                return nm.areNotificationsEnabled() ? "granted" : "denied";
            }
            // Asked before and Android will not ask again: blocked until changed in Settings.
            boolean asked = prefs.getBoolean("askedNotifications", false);
            return asked && !a.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS) ? "denied" : "default";
        }
        return nm.areNotificationsEnabled() ? "granted" : "denied";
    }

    @JavascriptInterface
    public void requestNotificationPermission() {
        a.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (Build.VERSION.SDK_INT >= 33 && "default".equals(notificationPermission())) {
                    a.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, MainActivity.ASK_NOTIFICATIONS);
                } else {
                    permissionAnswered();
                }
            }
        });
    }

    void permissionAnswered() {
        prefs.edit().putBoolean("askedNotifications", true).apply();
        a.js("window.__nxPermission && window.__nxPermission('" + notificationPermission() + "')");
    }

    /** What a locked phone shows instead of the message: no names, no details. */
    static Notification lockScreenVersion(Context c) {
        Notification.Builder p = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CHANNEL) : new Notification.Builder(c);
        return p.setSmallIcon(R.drawable.ic_stat).setColor(0xFF2468D2)
                .setContentTitle("Nextup hub").setContentText("New update. Unlock to read it.").build();
    }

    @JavascriptInterface
    public void notify(int id, String title, String body) {
        if (!"granted".equals(notificationPermission())) return;
        NotificationManager nm = (NotificationManager) a.getSystemService(Context.NOTIFICATION_SERVICE);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            PushReceiver.channel(a, nm);
            b = new Notification.Builder(a, CHANNEL);
        } else {
            b = new Notification.Builder(a).setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
        }
        Intent open = new Intent(a, MainActivity.class)
                .putExtra(MainActivity.EXTRA_NOTIFICATION, id)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap = PendingIntent.getActivity(a, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        b.setSmallIcon(R.drawable.ic_stat)
                .setColor(0xFF2468D2)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setContentIntent(tap)
                // Since 1.7: on a locked phone only "Nextup hub" shows; the text appears once it is unlocked
                // (customer names and project details stay off the lock screen).
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setPublicVersion(Bridge.lockScreenVersion(a))
                .setAutoCancel(true);
        nm.notify(id, b.build());
    }

    @JavascriptInterface
    public void cancel(int id) {
        ((NotificationManager) a.getSystemService(Context.NOTIFICATION_SERVICE)).cancel(id);
    }

    // ---- Push notifications (PushClient, PushReceiver) ----

    /** Signs this phone up with Google; answers window.__nxPushResult(token, error). */
    @JavascriptInterface
    public void pushRegister(String configJson) {
        PushClient.register(a, configJson, new PushClient.Done() {
            @Override
            public void done(String token, String error) {
                a.js("window.__nxPushResult && window.__nxPushResult(" + org.json.JSONObject.quote(token == null ? "" : token) + ", " + org.json.JSONObject.quote(error == null ? "" : error) + ")");
            }
        });
    }

    @JavascriptInterface
    public String pushToken() { return PushClient.prefs(a).getString("token", ""); }

    @JavascriptInterface
    public String pushStatus() { return PushClient.status(a); }

    @JavascriptInterface
    public void pushForget() { PushClient.prefs(a).edit().remove("token").apply(); }

    @JavascriptInterface
    public String deviceInfo() {
        try {
            return new org.json.JSONObject().put("version", PushClient.appVersionName(a)).put("model", (Build.MANUFACTURER + " " + Build.MODEL).trim()).put("android", Build.VERSION.RELEASE).toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    @JavascriptInterface
    public boolean getWakeScreen() { return prefs.getBoolean("wakeScreen", true); }

    @JavascriptInterface
    public void setWakeScreen(boolean on) { prefs.edit().putBoolean("wakeScreen", on).apply(); }

    /** What a tapped push notification was about, when it opened the app (once). */
    private String pendingOpen;

    void setPendingOpen(String json) { synchronized (this) { pendingOpen = json; } }

    @JavascriptInterface
    public String takePendingOpen() {
        synchronized (this) {
            String v = pendingOpen;
            pendingOpen = null;
            return v == null ? "" : v;
        }
    }

    // ---- Status and navigation bars follow the dashboard's light / dark theme ----

    @JavascriptInterface
    public void setBars(final String color, final boolean light) {
        a.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                int c;
                try { c = Color.parseColor(color); } catch (Exception e) { return; }
                a.getWindow().setStatusBarColor(c);
                a.getWindow().setNavigationBarColor(c);
                a.getWindow().getDecorView().setBackgroundColor(c);
                if (Build.VERSION.SDK_INT >= 23) {
                    View d = a.getWindow().getDecorView();
                    int f = d.getSystemUiVisibility();
                    f = light ? (f | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR) : (f & ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
                    if (Build.VERSION.SDK_INT >= 26) {
                        f = light ? (f | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR) : (f & ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
                    }
                    d.setSystemUiVisibility(f);
                }
            }
        });
    }

    private void toast(final String text) {
        a.runOnUiThread(new Runnable() {
            @Override
            public void run() { Toast.makeText(a, text, Toast.LENGTH_LONG).show(); }
        });
    }
}
