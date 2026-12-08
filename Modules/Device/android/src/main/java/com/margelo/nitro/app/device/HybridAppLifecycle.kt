package com.margelo.nitro.app.device

import android.app.Activity
import android.app.Application
import android.os.Bundle
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.invoke

/** Forwards background and foreground transitions to JavaScript by counting started activities. */
class HybridAppLifecycle : HybridAppLifecycleSpec() {
  companion object : HybridAppLifecycleSpec.Companion {
    @Volatile
    private var listener: Callback<(foreground: Boolean) -> Unit>? = null
    @Volatile
    private var started = 1
    private var registered = false

    override fun isForeground(): Boolean = started > 0

    @Synchronized
    override fun setListener(onChange: Callback<(foreground: Boolean) -> Unit>) {
      listener = onChange
      if (registered) return
      registered = true
      val application = DeviceModule.applicationContext as Application
      application.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
        override fun onActivityStarted(activity: Activity) {
          started += 1
          if (started == 1) listener?.invoke(true)
        }

        override fun onActivityStopped(activity: Activity) {
          started = maxOf(0, started - 1)
          if (started == 0) listener?.invoke(false)
        }

        override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}
        override fun onActivityResumed(activity: Activity) {}
        override fun onActivityPaused(activity: Activity) {}
        override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
        override fun onActivityDestroyed(activity: Activity) {}
      })
    }
  }
}
