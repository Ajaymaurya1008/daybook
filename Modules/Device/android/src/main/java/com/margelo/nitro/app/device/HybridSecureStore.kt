package com.margelo.nitro.app.device

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.margelo.nitro.core.Promise
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Encrypts small secrets with an AES-256-GCM key that never leaves the Android Keystore, and keeps
 * the ciphertext in private preferences. The preferences file is excluded from backups because the
 * key cannot be restored on another device.
 */
class HybridSecureStore : HybridSecureStoreSpec() {
  companion object : HybridSecureStoreSpec.Companion {
    private const val KEY_ALIAS = "daybook-secure-store"
    private const val PREFS = "daybook_secure_store"
    private const val IV_BYTES = 12
    private val lock = Any()

    private fun prefs() = DeviceModule.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun key(): SecretKey {
      val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
      (keyStore.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
      val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
      generator.init(
        KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
          .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
          .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
          .setKeySize(256)
          .build(),
      )
      return generator.generateKey()
    }

    override fun set(key: String, value: String): Promise<Unit> = Promise.async {
      synchronized(lock) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val sealed = cipher.iv + cipher.doFinal(value.toByteArray(Charsets.UTF_8))
        if (!prefs().edit().putString(key, Base64.encodeToString(sealed, Base64.NO_WRAP)).commit()) {
          throw IllegalStateException("The encrypted value could not be saved.")
        }
      }
    }

    override fun get(key: String): Promise<String?> = Promise.async {
      synchronized(lock) {
        val stored = prefs().getString(key, null) ?: return@async null
        val sealed = Base64.decode(stored, Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, sealed, 0, IV_BYTES))
        String(cipher.doFinal(sealed, IV_BYTES, sealed.size - IV_BYTES), Charsets.UTF_8)
      }
    }

    override fun remove(key: String): Promise<Unit> = Promise.async {
      synchronized(lock) { prefs().edit().remove(key).commit() }
    }
  }
}
