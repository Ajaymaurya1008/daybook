package com.margelo.nitro.app.device

import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContract
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import java.util.concurrent.atomic.AtomicInteger
import kotlin.coroutines.resume

/**
 * Launches an activity-result contract (a picker, a permission prompt) at any time, not only
 * during onCreate, and suspends until the result arrives.
 */
object ActivityResults {
  private val counter = AtomicInteger()

  suspend fun <I, O> launch(contract: ActivityResultContract<I, O>, input: I): O = withContext(Dispatchers.Main) {
    val activity = DeviceModule.currentActivity as? ComponentActivity
      ?: throw IllegalStateException("Daybook is not in the foreground.")
    suspendCancellableCoroutine { continuation ->
      val key = "app.daybook.result.${counter.incrementAndGet()}"
      lateinit var launcher: ActivityResultLauncher<I>
      launcher = activity.activityResultRegistry.register(key, contract) { output ->
        launcher.unregister()
        if (continuation.isActive) continuation.resume(output)
      }
      continuation.invokeOnCancellation { launcher.unregister() }
      launcher.launch(input)
    }
  }
}
