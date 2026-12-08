package com.margelo.nitro.app.device

import android.content.Context
import android.content.pm.PackageManager
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat

/** Runtime permission state and prompts, remembering which permissions were already asked for. */
object Permissions {
  private const val STORE = "app.daybook.permissions"

  fun state(permission: String): PermissionState {
    val context = DeviceModule.applicationContext
    if (ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED) return PermissionState.GRANTED
    val asked = context.getSharedPreferences(STORE, Context.MODE_PRIVATE).getBoolean(permission, false)
    return if (asked) PermissionState.DENIED else PermissionState.NOTDETERMINED
  }

  /** Shows the system prompt. After the user declines twice Android stops showing it and this returns false. */
  suspend fun request(permission: String): Boolean {
    if (state(permission) == PermissionState.GRANTED) return true
    val granted = ActivityResults.launch(ActivityResultContracts.RequestPermission(), permission)
    DeviceModule.applicationContext.getSharedPreferences(STORE, Context.MODE_PRIVATE).edit().putBoolean(permission, true).apply()
    return granted
  }
}
