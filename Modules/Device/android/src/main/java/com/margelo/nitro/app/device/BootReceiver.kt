package com.margelo.nitro.app.device

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Alarms do not survive a restart, so pending notifications are re-armed after boot. */
class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
      NotificationStore.rearmAll(context)
    }
  }
}
