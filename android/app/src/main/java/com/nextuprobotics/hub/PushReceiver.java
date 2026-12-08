package com.nextuprobotics.hub;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;

import org.json.JSONObject;

/**
 * A push message from the hub, delivered by Google Play services (even with the app closed and the
 * screen off). The hub sends data only (kind, id, title, body, tag); this shows it as a notification
 * on the lock screen and in the notification panel. Tapping it opens what it is about.
 *
 * Only Play services can send to this receiver (android:permission="com.google.android.c2dm.permission.SEND").
 */
public class PushReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        try {
            Intent wrapped = intent.getParcelableExtra("wrapped_intent");
            if (wrapped != null) intent = wrapped;
            Bundle e = intent.getExtras();
            String type = e == null ? null : e.getString("message_type");
            if (e != null && (type == null || "gcm".equals(type)) && e.getString("title") != null) {
                show(context, e.getString("kind", ""), e.getString("id", ""), e.getString("title"), e.getString("body", ""), e.getString("tag"));
            }
        } catch (Exception ignored) {
            // A message we cannot read is skipped.
        }
        if (isOrderedBroadcast()) setResultCode(Activity.RESULT_OK);
    }

    /** Shows one alert. The same tag replaces the earlier one, so the app's own copy never doubles it. */
    static void show(Context c, String kind, String id, String title, String body, String tag) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || !nm.areNotificationsEnabled()) return;
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            channel(c, nm);
            b = new Notification.Builder(c, Bridge.CHANNEL);
        } else {
            b = new Notification.Builder(c).setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
        }
        String json = "{}";
        try { json = new JSONObject().put("kind", kind).put("id", id).toString(); } catch (Exception ignored) { }
        if (tag == null || tag.isEmpty()) tag = kind + "-" + id;
        Intent open = new Intent(c, MainActivity.class)
                .putExtra(MainActivity.EXTRA_PUSH, json)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tap = PendingIntent.getActivity(c, tag.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        b.setSmallIcon(R.drawable.ic_stat)
                .setColor(0xFF2468D2)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setContentIntent(tap)
                .setAutoCancel(true)
                .setShowWhen(true)
                .setWhen(System.currentTimeMillis())
                .setCategory(Notification.CATEGORY_MESSAGE)
                // Since 1.7: on a locked phone only "Nextup hub" shows; the text appears once it is unlocked
                // (customer names and project details stay off the lock screen).
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setPublicVersion(Bridge.lockScreenVersion(c));
        nm.notify(tag, 1, b.build());
        wakeScreen(c);
    }

    static void channel(Context c, NotificationManager nm) {
        if (Build.VERSION.SDK_INT < 26 || nm.getNotificationChannel(Bridge.CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(Bridge.CHANNEL, c.getString(R.string.alerts_channel), NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Tickets for you, new website enquiries and bug reports");
        ch.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        ch.enableVibration(true);
        nm.createNotificationChannel(ch);
    }

    /** Lights the screen up for a few seconds when it is off (Settings → Alerts, on by default). */
    @SuppressWarnings("deprecation")
    static void wakeScreen(Context c) {
        if (!c.getSharedPreferences("nx", Context.MODE_PRIVATE).getBoolean("wakeScreen", true)) return;
        try {
            PowerManager pm = (PowerManager) c.getSystemService(Context.POWER_SERVICE);
            if (pm == null || pm.isInteractive()) return;
            PowerManager.WakeLock wl = pm.newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP | PowerManager.ON_AFTER_RELEASE, "nextup:alert");
            wl.acquire(5000);
        } catch (Exception ignored) {
            // Some phones do not allow it: the notification still shows.
        }
    }
}
