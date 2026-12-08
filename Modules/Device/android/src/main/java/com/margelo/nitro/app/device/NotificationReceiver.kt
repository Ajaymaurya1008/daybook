package com.margelo.nitro.app.device

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/** Posts a scheduled notification when its alarm fires, then arms the next repeat. */
class NotificationReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val id = intent.getStringExtra(NotificationStore.EXTRA_ID) ?: return
    val request = NotificationStore.load(context, id) ?: return
    NotificationStore.ensureChannel(context)
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
    val content = launch?.let { PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) }
    val icon = context.applicationInfo.icon.takeIf { it != 0 } ?: android.R.drawable.ic_popup_reminder
    val notification = NotificationCompat.Builder(context, NotificationStore.CHANNEL)
      .setSmallIcon(icon)
      .setContentTitle(request.title)
      .setContentText(request.body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(request.body))
      .setContentIntent(content)
      .setAutoCancel(true)
      .build()
    if (NotificationManagerCompat.from(context).areNotificationsEnabled()) {
      context.getSystemService(NotificationManager::class.java).notify(id.hashCode(), notification)
    }
    val next = NotificationStore.nextFireAt(request, System.currentTimeMillis())
    if (next == null) NotificationStore.remove(context, id) else NotificationStore.save(context, request.copy(fireAt = next.toDouble()))
  }
}
