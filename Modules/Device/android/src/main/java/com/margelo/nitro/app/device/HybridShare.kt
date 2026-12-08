package com.margelo.nitro.app.device

import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import com.margelo.nitro.core.Promise
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

class HybridShare : HybridShareSpec() {
  companion object : HybridShareSpec.Companion {
    override fun shareFile(path: String, mimeType: String, title: String): Promise<Boolean> {
      return Promise.async {
        val file = File(path)
        if (!file.exists()) throw IllegalArgumentException("There is no file to share at $path.")
        withContext(Dispatchers.Main) {
          val activity = DeviceModule.currentActivity ?: throw IllegalStateException("Daybook is not in the foreground.")
          val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.daybook.files", file)
          val send = Intent(Intent.ACTION_SEND)
            .setType(mimeType)
            .putExtra(Intent.EXTRA_STREAM, uri)
            .putExtra(Intent.EXTRA_TITLE, title)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
          val chooser = Intent.createChooser(send, title).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
          activity.startActivity(chooser)
          // Android's chooser does not report whether the user finished sharing.
          true
        }
      }
    }

    override fun pickDocument(mimeTypes: Array<String>): Promise<String?> {
      return Promise.async {
        val types = if (mimeTypes.isEmpty()) arrayOf("*/*") else mimeTypes
        val uri = ActivityResults.launch(ActivityResultContracts.OpenDocument(), types) ?: return@async null
        withContext(Dispatchers.IO) { copyToCache(uri) }
      }
    }

    private fun copyToCache(uri: Uri): String {
      val resolver = DeviceModule.applicationContext.contentResolver
      val name = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
        if (cursor.moveToFirst()) cursor.getString(0) else null
      } ?: "import"
      val directory = File(DeviceModule.applicationContext.cacheDir, "imports").apply { mkdirs() }
      val destination = File(directory, name.replace(Regex("[/\\\\]"), "_"))
      val input = resolver.openInputStream(uri) ?: throw IllegalStateException("The chosen file could not be opened.")
      input.use { source -> destination.outputStream().use { source.copyTo(it) } }
      return destination.absolutePath
    }
  }
}
