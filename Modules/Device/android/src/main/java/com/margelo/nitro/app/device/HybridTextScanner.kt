package com.margelo.nitro.app.device

import android.app.Activity
import android.content.pm.PackageManager
import android.net.Uri
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import com.margelo.nitro.core.Promise
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

class HybridTextScanner : HybridTextScannerSpec() {
  companion object : HybridTextScannerSpec.Companion {
    override val isCameraScanAvailable: Boolean
      get() = DeviceModule.applicationContext.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)

    override fun scanWithCamera(imagePath: String): Promise<ScanResult?> {
      return Promise.async {
        val activity = DeviceModule.currentActivity ?: throw IllegalStateException("Daybook is not in the foreground.")
        val options = GmsDocumentScannerOptions.Builder()
          .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
          .setGalleryImportAllowed(true)
          .setPageLimit(5)
          .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
          .build()
        val sender = withContext(Dispatchers.Main) { GmsDocumentScanning.getClient(options).getStartScanIntent(activity).await() }
        val result = ActivityResults.launch(ActivityResultContracts.StartIntentSenderForResult(), IntentSenderRequest.Builder(sender).build())
        if (result.resultCode != Activity.RESULT_OK) return@async null
        val pages = GmsDocumentScanningResult.fromActivityResultIntent(result.data)?.pages.orEmpty()
        if (pages.isEmpty()) return@async null
        val bitmaps = withContext(Dispatchers.IO) { pages.map { TextRecognition.decode(it.imageUri) } }
        TextRecognition.process(bitmaps, imagePath)
      }
    }

    override fun pickImage(imagePath: String): Promise<ScanResult?> {
      return Promise.async {
        val request = PickVisualMediaRequest.Builder().setMediaType(ActivityResultContracts.PickVisualMedia.ImageOnly).build()
        val uri = ActivityResults.launch(ActivityResultContracts.PickVisualMedia(), request) ?: return@async null
        val bitmap = withContext(Dispatchers.IO) { TextRecognition.decode(uri) }
        TextRecognition.process(listOf(bitmap), imagePath)
      }
    }

    override fun recognizeFile(path: String, imagePath: String): Promise<ScanResult> {
      return Promise.async(kotlinx.coroutines.CoroutineScope(Dispatchers.IO)) {
        val file = File(path)
        if (!file.exists()) throw IllegalArgumentException("There is no file at $path.")
        val pages = if (file.extension.equals("pdf", ignoreCase = true)) TextRecognition.renderPdf(file) else listOf(TextRecognition.decode(Uri.fromFile(file)))
        TextRecognition.process(pages, imagePath)
      }
    }
  }
}
