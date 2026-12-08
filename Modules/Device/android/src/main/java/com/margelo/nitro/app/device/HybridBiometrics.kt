package com.margelo.nitro.app.device

import android.app.KeyguardManager
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.core.Promise
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

class HybridBiometrics : HybridBiometricsSpec() {
  companion object : HybridBiometricsSpec.Companion {
    override fun biometryKind(): BiometryKind {
      val result = BiometricManager.from(DeviceModule.applicationContext).canAuthenticate(BIOMETRIC_WEAK)
      return if (result == BiometricManager.BIOMETRIC_SUCCESS) BiometryKind.BIOMETRIC else BiometryKind.NONE
    }

    override fun isDeviceSecure(): Boolean =
      DeviceModule.applicationContext.getSystemService(KeyguardManager::class.java).isDeviceSecure

    override fun authenticate(reason: String): Promise<Boolean> {
      if (!isDeviceSecure()) return Promise.rejected(IllegalStateException("Set a screen lock to use the app lock."))
      return Promise.async {
        withContext(Dispatchers.Main) {
          val activity = DeviceModule.currentActivity as? FragmentActivity
            ?: throw IllegalStateException("Daybook is not in the foreground.")
          suspendCancellableCoroutine { continuation ->
            val prompt = BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), object : BiometricPrompt.AuthenticationCallback() {
              override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                if (continuation.isActive) continuation.resume(true)
              }

              override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                if (!continuation.isActive) return
                when (errorCode) {
                  BiometricPrompt.ERROR_USER_CANCELED, BiometricPrompt.ERROR_NEGATIVE_BUTTON, BiometricPrompt.ERROR_CANCELED,
                  BiometricPrompt.ERROR_LOCKOUT, BiometricPrompt.ERROR_LOCKOUT_PERMANENT, BiometricPrompt.ERROR_TIMEOUT -> continuation.resume(false)
                  else -> continuation.resumeWithException(IllegalStateException(errString.toString()))
                }
              }
              // A rejected fingerprint keeps the prompt open for another try, so nothing settles here.
            })
            val info = BiometricPrompt.PromptInfo.Builder()
              .setTitle("Unlock Daybook")
              .setSubtitle(reason)
              .setAllowedAuthenticators(BIOMETRIC_WEAK or DEVICE_CREDENTIAL)
              .build()
            continuation.invokeOnCancellation { prompt.cancelAuthentication() }
            prompt.authenticate(info)
          }
        }
      }
    }
  }
}
