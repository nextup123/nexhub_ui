package com.nextuprobotics.hub;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.Manifest;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.GeolocationPermissions;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * The Nextup company hub on a phone: the dashboard's screens (built into assets/www by
 * `npm run android`) in a WebView. They are served from https://appassets.androidplatform.net,
 * a name reserved for exactly this, so the page is a normal secure https page. The hub address
 * is built into those screens and is never shown. Links to anything else (phone numbers, email,
 * WhatsApp, websites) open in the phone's own apps.
 */
public class MainActivity extends Activity {
    static final String HOST = "appassets.androidplatform.net";
    static final String START = "https://" + HOST + "/index.html";
    static final String EXTRA_NOTIFICATION = "nx_notification";
    static final String EXTRA_PUSH = "nx_push";
    static final int PICK_FILE = 1;
    static final int ASK_NOTIFICATIONS = 2;
    static final int ASK_LOCATION = 3;

    WebView web;
    Bridge bridge;
    private ValueCallback<Uri[]> filePick;
    private Uri cameraUri; // where a photo taken for an event goes (Pictures/Nextup Hub)
    // A check-in outside the office asked for the location and Android is asking the person (since 1.8.0).
    private String geoOrigin;
    private GeolocationPermissions.Callback geoCallback;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(false); // target="_blank" links come to shouldOverrideUrlLoading
        s.setGeolocationEnabled(true); // check-in outside the office sends the phone's location (hub 1.19)
        s.setUserAgentString(s.getUserAgentString() + " NextupHubApp/" + BridgeInfo.version(this));

        bridge = new Bridge(this);
        web.addJavascriptInterface(bridge, "NextupApp");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (!"https".equals(u.getScheme()) || !HOST.equals(u.getHost())) return null; // the hub, fonts: normal network
                return asset(u.getPath());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if ("https".equals(u.getScheme()) && HOST.equals(u.getHost())) return false;
                openOutside(u);
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            /**
             * The page asked for the location (navigator.geolocation). Only the app's own screens may;
             * Android asks the person the first time, and the answer is checked again every time, so
             * taking the permission away in Settings works at once.
             */
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                if (origin == null || !HOST.equals(Uri.parse(origin).getHost())) {
                    callback.invoke(origin, false, false);
                    return;
                }
                if (hasLocationPermission()) {
                    callback.invoke(origin, true, false);
                    return;
                }
                if (geoCallback != null) geoCallback.invoke(geoOrigin, false, false);
                geoOrigin = origin;
                geoCallback = callback;
                requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, ASK_LOCATION);
            }

            @Override
            public void onGeolocationPermissionsHidePrompt() {
                geoCallback = null;
                geoOrigin = null;
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePick != null) filePick.onReceiveValue(null);
                filePick = callback;
                boolean images = onlyImages(params.getAcceptTypes());
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                pick.addCategory(Intent.CATEGORY_OPENABLE);
                // CSV files are often labelled oddly by phones: for anything but photos, let every file be picked
                pick.setType(images ? "image/*" : "*/*");
                if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                Intent chooser = Intent.createChooser(pick, images ? "Add photos" : "Choose a file");
                cameraUri = null;
                if (images && Build.VERSION.SDK_INT >= 29) {
                    // Offer the camera too: on site it is quicker to take the photo straight away.
                    try {
                        ContentValues v = new ContentValues();
                        v.put(MediaStore.MediaColumns.DISPLAY_NAME, "nextup-" + System.currentTimeMillis() + ".jpg");
                        v.put(MediaStore.MediaColumns.MIME_TYPE, "image/jpeg");
                        v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Nextup Hub");
                        cameraUri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
                        if (cameraUri != null) {
                            Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                            cam.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
                            cam.setClipData(ClipData.newRawUri("photo", cameraUri));
                            cam.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                            chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{cam});
                        }
                    } catch (Exception e) {
                        cameraUri = null;
                    }
                }
                try {
                    startActivityForResult(chooser, PICK_FILE);
                    return true;
                } catch (ActivityNotFoundException e) {
                    dropCameraUri();
                    filePick = null;
                    Toast.makeText(MainActivity.this, "No app on this phone can pick files", Toast.LENGTH_LONG).show();
                    return false;
                }
            }
        });

        if (saved != null) web.restoreState(saved);
        if (web.getUrl() == null) web.loadUrl(START);
        fromNotification(getIntent());
    }

    /** Files of the built dashboard, from assets/www. */
    WebResourceResponse asset(String path) {
        if (path == null || path.equals("/") || path.isEmpty()) path = "/index.html";
        if (path.contains("..")) return notFound();
        String file = "www" + path;
        try {
            InputStream in = getAssets().open(file);
            String mime = mimeOf(file);
            WebResourceResponse r = new WebResourceResponse(mime, mime.startsWith("text/") || mime.endsWith("javascript") || mime.endsWith("json") || mime.endsWith("svg+xml") ? "utf-8" : null, in);
            Map<String, String> h = new HashMap<>();
            h.put("Cache-Control", "no-cache");
            r.setResponseHeaders(h);
            return r;
        } catch (IOException e) {
            return notFound();
        }
    }

    private static WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
    }

    static String mimeOf(String name) {
        String n = name.toLowerCase();
        if (n.endsWith(".html")) return "text/html";
        if (n.endsWith(".js") || n.endsWith(".mjs")) return "text/javascript";
        if (n.endsWith(".css")) return "text/css";
        if (n.endsWith(".svg")) return "image/svg+xml";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
        if (n.endsWith(".webp")) return "image/webp";
        if (n.endsWith(".ico")) return "image/x-icon";
        if (n.endsWith(".json")) return "application/json";
        if (n.endsWith(".woff2")) return "font/woff2";
        if (n.endsWith(".woff")) return "font/woff";
        if (n.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    void openOutside(Uri u) {
        String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase();
        // Only ordinary links: never intent:// or file:// from a page.
        if (!(scheme.equals("https") || scheme.equals("http") || scheme.equals("tel") || scheme.equals("mailto") || scheme.equals("sms") || scheme.equals("whatsapp"))) return;
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, u);
            i.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "No app on this phone can open this link", Toast.LENGTH_LONG).show();
        }
    }

    static boolean onlyImages(String[] accept) {
        if (accept == null || accept.length == 0) return false;
        for (String a : accept) {
            String t = a == null ? "" : a.trim().toLowerCase();
            if (t.isEmpty() || !(t.startsWith("image/") || t.matches("\\.(jpe?g|png|webp|heic|gif)"))) return false;
        }
        return true;
    }

    private void dropCameraUri() {
        if (cameraUri != null) {
            try { getContentResolver().delete(cameraUri, null, null); } catch (Exception ignored) { }
            cameraUri = null;
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request == PICK_FILE && filePick != null) {
            List<Uri> picked = new ArrayList<>();
            if (result == RESULT_OK) {
                if (data != null && data.getClipData() != null) {
                    ClipData c = data.getClipData();
                    for (int i = 0; i < c.getItemCount(); i++) if (c.getItemAt(i).getUri() != null) picked.add(c.getItemAt(i).getUri());
                } else if (data != null && data.getData() != null) {
                    picked.add(data.getData());
                }
                if (picked.isEmpty() && cameraUri != null) { picked.add(cameraUri); cameraUri = null; } // the camera answers with no data
            }
            if (picked.isEmpty() || !picked.contains(cameraUri)) dropCameraUri();
            filePick.onReceiveValue(picked.isEmpty() ? null : picked.toArray(new Uri[0]));
            filePick = null;
            return;
        }
        super.onActivityResult(request, result, data);
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        if (request == ASK_NOTIFICATIONS) bridge.permissionAnswered();
        else if (request == ASK_LOCATION) {
            // Approximate location is enough too (Android 12+ lets people pick it): the hub flags rough fixes.
            boolean granted = false;
            if (results != null) for (int r : results) if (r == PackageManager.PERMISSION_GRANTED) granted = true;
            if (geoCallback != null) geoCallback.invoke(geoOrigin, granted, false);
            geoCallback = null;
            geoOrigin = null;
            if (!granted) Toast.makeText(this, "Location is needed to check in outside the office", Toast.LENGTH_LONG).show();
        }
        else super.onRequestPermissionsResult(request, permissions, results);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        fromNotification(intent);
    }

    /** A tapped notification opens what it is about. */
    private void fromNotification(Intent intent) {
        if (intent != null && intent.hasExtra(EXTRA_PUSH)) {
            // A push notification: kept until the screens are ready to open it (the app may be starting).
            bridge.setPendingOpen(intent.getStringExtra(EXTRA_PUSH));
            intent.removeExtra(EXTRA_PUSH);
            js("if (window.__nxOpen) { var v = NextupApp.takePendingOpen(); if (v) window.__nxOpen(v) }");
            return;
        }
        if (intent == null || !intent.hasExtra(EXTRA_NOTIFICATION)) return;
        int id = intent.getIntExtra(EXTRA_NOTIFICATION, 0);
        intent.removeExtra(EXTRA_NOTIFICATION);
        js("window.__nxNotificationClick && window.__nxNotificationClick(" + id + ")");
    }

    void js(final String code) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() { if (web != null) web.evaluateJavascript(code, null); }
        });
    }

    // The WebView is not paused in the background, so live updates (and notifications) keep coming
    // until Android stops the app. The page is told it is hidden, as a browser tab would be.
    @Override
    protected void onStart() {
        super.onStart();
        js("window.__nxSetBackground && window.__nxSetBackground(false)");
    }

    @Override
    protected void onStop() {
        js("window.__nxSetBackground && window.__nxSetBackground(true)");
        super.onStop();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    /** Small helpers that do not need an Activity. */
    static final class BridgeInfo {
        static String version(Activity a) {
            try {
                return a.getPackageManager().getPackageInfo(a.getPackageName(), 0).versionName;
            } catch (Exception e) {
                return "1";
            }
        }
    }

    static boolean atLeast(int sdk) { return Build.VERSION.SDK_INT >= sdk; }

    boolean hasLocationPermission() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }
}
