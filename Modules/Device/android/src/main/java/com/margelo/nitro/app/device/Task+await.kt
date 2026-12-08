package com.margelo.nitro.app.device

import com.google.android.gms.tasks.Task
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** Suspends until a Google Play services or ML Kit task completes. */
suspend fun <T> Task<T>.await(): T = suspendCancellableCoroutine { continuation ->
  addOnCompleteListener { task ->
    val error = task.exception
    when {
      error != null -> continuation.resumeWithException(error)
      task.isCanceled -> continuation.cancel()
      else -> continuation.resume(task.result)
    }
  }
}
