package com.margelo.nitro.app.device

import android.Manifest
import android.content.pm.PackageManager
import android.provider.Telephony
import com.margelo.nitro.core.Promise

class HybridSmsInbox : HybridSmsInboxSpec() {
  companion object : HybridSmsInboxSpec.Companion {
    override val isSupported: Boolean
      get() = DeviceModule.applicationContext.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY)

    override fun permissionState(): Promise<PermissionState> = Promise.resolved(Permissions.state(Manifest.permission.READ_SMS))

    override fun requestPermission(): Promise<Boolean> = Promise.async { Permissions.request(Manifest.permission.READ_SMS) }

    override fun read(since: Double, limit: Double): Promise<Array<SmsMessage>> {
      if (Permissions.state(Manifest.permission.READ_SMS) != PermissionState.GRANTED) {
        return Promise.rejected(SecurityException("Permission to read SMS has not been granted."))
      }
      return Promise.parallel {
        val resolver = DeviceModule.applicationContext.contentResolver
        val projection = arrayOf(Telephony.Sms._ID, Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE)
        val messages = mutableListOf<SmsMessage>()
        resolver.query(Telephony.Sms.Inbox.CONTENT_URI, projection, "${Telephony.Sms.DATE} > ?", arrayOf(since.toLong().toString()), "${Telephony.Sms.DATE} DESC")?.use { cursor ->
          while (cursor.moveToNext() && messages.size < limit.toInt()) {
            messages += SmsMessage(cursor.getString(0), cursor.getString(1) ?: "", cursor.getString(2) ?: "", cursor.getLong(3).toDouble())
          }
        }
        messages.toTypedArray()
      }
    }
  }
}
