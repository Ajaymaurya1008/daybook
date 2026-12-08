package com.margelo.nitro.app.device

import android.Manifest
import android.os.Build
import androidx.core.app.NotificationManagerCompat
import com.margelo.nitro.core.Promise

class HybridLocalNotifications : HybridLocalNotificationsSpec() {
  companion object : HybridLocalNotificationsSpec.Companion {
    override fun permissionState(): Promise<PermissionState> {
      val context = DeviceModule.applicationContext
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
        return Promise.resolved(if (NotificationManagerCompat.from(context).areNotificationsEnabled()) PermissionState.GRANTED else PermissionState.DENIED)
      }
      return Promise.resolved(Permissions.state(Manifest.permission.POST_NOTIFICATIONS))
    }

    override fun requestPermission(): Promise<Boolean> {
      return Promise.async {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) Permissions.request(Manifest.permission.POST_NOTIFICATIONS)
        else NotificationManagerCompat.from(DeviceModule.applicationContext).areNotificationsEnabled()
      }
    }

    override fun schedule(request: NotificationRequest): Promise<Unit> {
      return Promise.parallel {
        val context = DeviceModule.applicationContext
        val next = NotificationStore.nextFireAt(request, System.currentTimeMillis())
          ?: throw IllegalArgumentException("The notification time ${request.fireAt} is in the past.")
        NotificationStore.ensureChannel(context)
        NotificationStore.save(context, request.copy(fireAt = next.toDouble()))
      }
    }

    override fun cancel(idPrefix: String): Promise<Unit> {
      val context = DeviceModule.applicationContext
      for (id in NotificationStore.ids(context)) if (id.startsWith(idPrefix)) NotificationStore.remove(context, id)
      return Promise.resolved(Unit)
    }

    override fun pendingIds(): Promise<Array<String>> = Promise.resolved(NotificationStore.ids(DeviceModule.applicationContext).toTypedArray())
  }
}
