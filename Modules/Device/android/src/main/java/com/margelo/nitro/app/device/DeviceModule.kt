package com.margelo.nitro.app.device

import android.app.Activity
import android.content.Context
import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer
import java.lang.ref.WeakReference

/** Captures the application context and current activity for the Device module's services. */
object DeviceModule : NitroActivityInitializer {
  @Volatile
  private var context: Context? = null
  @Volatile
  private var activityReference: WeakReference<Activity>? = null

  override fun onCreate(activity: NitroActivity) {
    context = activity.applicationContext
    activityReference = WeakReference(activity)
  }

  val applicationContext: Context
    get() = context ?: throw IllegalStateException("The Device module is not initialised. NitroActivity must start first.")

  val currentActivity: Activity?
    get() = activityReference?.get()
}
