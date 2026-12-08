package com.margelo.nitro.app.device

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import org.json.JSONObject
import java.util.Calendar

/**
 * Persists scheduled notifications and arms one inexact alarm per notification. Persisting lets
 * [NotificationReceiver] re-arm repeats and lets the boot receiver restore alarms after a restart.
 */
object NotificationStore {
  private const val STORE = "app.daybook.notifications"
  const val CHANNEL = "daybook-reminders"
  const val EXTRA_ID = "app.daybook.notification.id"

  fun save(context: Context, request: NotificationRequest) {
    val value = JSONObject()
      .put("title", request.title)
      .put("body", request.body)
      .put("fireAt", request.fireAt)
      .put("repeats", request.repeats.value)
    prefs(context).edit().putString(request.id, value.toString()).apply()
    arm(context, request.id, request.fireAt.toLong())
  }

  fun load(context: Context, id: String): NotificationRequest? {
    val text = prefs(context).getString(id, null) ?: return null
    val value = JSONObject(text)
    val repeats = NotificationRepeat.entries.firstOrNull { it.value == value.getInt("repeats") } ?: NotificationRepeat.NEVER
    return NotificationRequest(id, value.getString("title"), value.getString("body"), value.getDouble("fireAt"), repeats)
  }

  fun ids(context: Context): List<String> = prefs(context).all.keys.toList()

  fun remove(context: Context, id: String) {
    prefs(context).edit().remove(id).apply()
    context.getSystemService(AlarmManager::class.java).cancel(pendingIntent(context, id))
  }

  /** Re-arms every stored notification, moving repeats forward to their next future time. */
  fun rearmAll(context: Context) {
    for (id in ids(context)) {
      val request = load(context, id) ?: continue
      val next = nextFireAt(request, System.currentTimeMillis())
      if (next == null) remove(context, id) else save(context, request.copy(fireAt = next.toDouble()))
    }
  }

  /** The next delivery after `now`, or null for a one-off notification whose time has passed. */
  fun nextFireAt(request: NotificationRequest, now: Long): Long? {
    var time = request.fireAt.toLong()
    if (time > now) return time
    val step = when (request.repeats) {
      NotificationRepeat.NEVER -> return null
      NotificationRepeat.DAILY -> Calendar.DAY_OF_YEAR to 1
      NotificationRepeat.WEEKLY -> Calendar.WEEK_OF_YEAR to 1
    }
    val calendar = Calendar.getInstance().apply { timeInMillis = time }
    while (time <= now) {
      calendar.add(step.first, step.second)
      time = calendar.timeInMillis
    }
    return time
  }

  fun ensureChannel(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(NotificationManager::class.java)
    if (manager.getNotificationChannel(CHANNEL) == null) {
      val channel = NotificationChannel(CHANNEL, "Reminders and alerts", NotificationManager.IMPORTANCE_DEFAULT)
      channel.description = "Budget warnings, bill reminders and spending summaries"
      manager.createNotificationChannel(channel)
    }
  }

  private fun arm(context: Context, id: String, at: Long) {
    // Inexact alarms need no special permission; a reminder a few minutes late is fine.
    context.getSystemService(AlarmManager::class.java).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pendingIntent(context, id))
  }

  private fun pendingIntent(context: Context, id: String): PendingIntent {
    val intent = Intent(context, NotificationReceiver::class.java)
      .setData(Uri.parse("daybook://notification/${Uri.encode(id)}"))
      .putExtra(EXTRA_ID, id)
    return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  private fun prefs(context: Context) = context.getSharedPreferences(STORE, Context.MODE_PRIVATE)
}
