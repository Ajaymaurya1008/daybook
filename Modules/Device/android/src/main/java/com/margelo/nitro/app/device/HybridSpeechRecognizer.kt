package com.margelo.nitro.app.device

import android.Manifest
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.speech.SpeechRecognizer
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.invoke

class HybridSpeechRecognizer : HybridSpeechRecognizerSpec() {
  companion object : HybridSpeechRecognizerSpec.Companion {
    private val main = Handler(Looper.getMainLooper())
    /** The active session. Only touched on the main Looper. */
    private var session: SpeechSession? = null

    override fun isAvailable(locale: String): Boolean = SpeechRecognizer.isRecognitionAvailable(DeviceModule.applicationContext)

    override fun isOnDevice(locale: String): Boolean =
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && SpeechRecognizer.isOnDeviceRecognitionAvailable(DeviceModule.applicationContext)

    override fun permissionState(): Promise<PermissionState> = Promise.resolved(Permissions.state(Manifest.permission.RECORD_AUDIO))

    override fun requestPermission(): Promise<Boolean> = Promise.async { Permissions.request(Manifest.permission.RECORD_AUDIO) }

    override fun listen(locale: String, onPartial: Callback<(text: String) -> Unit>): Promise<String> {
      if (Permissions.state(Manifest.permission.RECORD_AUDIO) != PermissionState.GRANTED) {
        return Promise.rejected(SecurityException("Microphone permission is needed."))
      }
      if (!SpeechRecognizer.isRecognitionAvailable(DeviceModule.applicationContext)) {
        return Promise.rejected(IllegalStateException("No speech recognition service is installed on this device."))
      }
      val promise = Promise<String>()
      main.post {
        session?.cancel()
        val next = SpeechSession(locale, promise, { text -> onPartial(text) }) { finished ->
          if (session === finished) session = null
        }
        session = next
        try {
          next.start()
        } catch (error: Throwable) {
          next.fail(error)
        }
      }
      return promise
    }

    override fun stop() {
      main.post { session?.stop() }
    }
  }
}
