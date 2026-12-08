package com.margelo.nitro.app.device

import android.util.Base64
import com.margelo.nitro.core.Promise
import java.io.File

class HybridFiles : HybridFilesSpec() {
  companion object : HybridFilesSpec.Companion {
    override val documentsDirectory: String
      get() = DeviceModule.applicationContext.filesDir.absolutePath

    override val cacheDirectory: String
      get() = DeviceModule.applicationContext.cacheDir.absolutePath

    override fun writeText(path: String, contents: String): Promise<Unit> {
      return Promise.parallel { writeAtomically(File(path), contents.toByteArray(Charsets.UTF_8)) }
    }

    override fun writeBase64(path: String, base64: String): Promise<Unit> {
      return Promise.parallel {
        val bytes = try {
          Base64.decode(base64, Base64.DEFAULT)
        } catch (error: IllegalArgumentException) {
          throw IllegalArgumentException("The data to write is not valid base64.", error)
        }
        writeAtomically(File(path), bytes)
      }
    }

    override fun readText(path: String): Promise<String> {
      return Promise.parallel { File(path).readText(Charsets.UTF_8) }
    }

    override fun readBase64(path: String): Promise<String> {
      return Promise.parallel { Base64.encodeToString(File(path).readBytes(), Base64.NO_WRAP) }
    }

    override fun exists(path: String): Boolean = File(path).exists()

    override fun remove(path: String) {
      File(path).deleteRecursively()
    }

    override fun fileSize(path: String): Double {
      val file = File(path)
      return if (file.exists()) file.length().toDouble() else 0.0
    }

    /** Writes to a sibling temporary file first, so a crash never leaves a half-written file. */
    private fun writeAtomically(file: File, bytes: ByteArray) {
      file.parentFile?.mkdirs()
      val temporary = File(file.parentFile, ".${file.name}.tmp")
      temporary.writeBytes(bytes)
      if (!temporary.renameTo(file)) {
        file.writeBytes(bytes)
        temporary.delete()
      }
    }
  }
}
