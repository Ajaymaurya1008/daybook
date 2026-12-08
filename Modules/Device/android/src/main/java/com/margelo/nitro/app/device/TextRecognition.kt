package com.margelo.nitro.app.device

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import androidx.exifinterface.media.ExifInterface
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.io.File
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import com.google.mlkit.vision.text.TextRecognition as MlKitTextRecognition

/** On-device OCR with ML Kit, plus the image handling around it. */
object TextRecognition {
  private const val MAX_DIMENSION = 3000
  private const val PAGE_LIMIT = 5

  /** Saves the first page and recognises every page. */
  suspend fun process(pages: List<Bitmap>, imagePath: String): ScanResult {
    val first = pages.firstOrNull() ?: throw IllegalStateException("Nothing was scanned.")
    val output = File(imagePath)
    output.parentFile?.mkdirs()
    output.outputStream().use { first.compress(Bitmap.CompressFormat.JPEG, 82, it) }
    val recognizer = MlKitTextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
    try {
      val lines = mutableListOf<String>()
      for (page in pages) lines += mergeRows(recognizer.process(InputImage.fromBitmap(page, 0)).await())
      return ScanResult(lines.toTypedArray(), imagePath, pages.size.toDouble())
    } finally {
      recognizer.close()
    }
  }

  /** Joins text on the same printed row, so "Total" and "Rs 1,240.00" stay together. */
  private fun mergeRows(text: Text): List<String> {
    data class Piece(val top: Int, val bottom: Int, val left: Int, val value: String)
    val pieces = text.textBlocks.flatMap { it.lines }.mapNotNull { line ->
      val box = line.boundingBox ?: return@mapNotNull null
      Piece(box.top, box.bottom, box.left, line.text)
    }.sortedBy { it.top }
    val rows = mutableListOf<MutableList<Piece>>()
    for (piece in pieces) {
      val row = rows.lastOrNull()
      val reference = row?.first()
      if (reference != null && abs((reference.top + reference.bottom) / 2 - (piece.top + piece.bottom) / 2) < minOf(reference.bottom - reference.top, piece.bottom - piece.top) / 2) {
        row.add(piece)
      } else {
        rows.add(mutableListOf(piece))
      }
    }
    return rows.map { row -> row.sortedBy { it.left }.joinToString("   ") { it.value } }
  }

  /** Decodes an image applying its EXIF rotation and downsizing very large photos. */
  fun decode(uri: Uri): Bitmap {
    val resolver = DeviceModule.applicationContext.contentResolver
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw IllegalArgumentException("This file is not an image that can be read.")
    var sample = 1
    while (max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= MAX_DIMENSION) sample *= 2
    val bitmap = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample }) }
      ?: throw IllegalArgumentException("This image could not be decoded.")
    val orientation = resolver.openInputStream(uri)?.use { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL) }
      ?: ExifInterface.ORIENTATION_NORMAL
    val degrees = when (orientation) {
      ExifInterface.ORIENTATION_ROTATE_90 -> 90f
      ExifInterface.ORIENTATION_ROTATE_180 -> 180f
      ExifInterface.ORIENTATION_ROTATE_270 -> 270f
      else -> 0f
    }
    if (degrees == 0f) return bitmap
    return Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, Matrix().apply { postRotate(degrees) }, true)
  }

  /** Renders up to five PDF pages at roughly 200 dpi on a white background. */
  fun renderPdf(file: File): List<Bitmap> {
    val descriptor = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    val renderer = try {
      PdfRenderer(descriptor)
    } catch (error: Exception) {
      descriptor.close()
      throw IllegalArgumentException("This PDF could not be opened. It may be damaged or password protected.", error)
    }
    renderer.use {
      if (renderer.pageCount == 0) throw IllegalArgumentException("This PDF has no pages.")
      return (0 until min(renderer.pageCount, PAGE_LIMIT)).map { index ->
        renderer.openPage(index).use { page ->
          val scale = min(200f / 72f, MAX_DIMENSION.toFloat() / max(page.width, page.height))
          val bitmap = Bitmap.createBitmap((page.width * scale).toInt(), (page.height * scale).toInt(), Bitmap.Config.ARGB_8888)
          Canvas(bitmap).drawColor(Color.WHITE)
          page.render(bitmap, null, Matrix().apply { setScale(scale, scale) }, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
          bitmap
        }
      }
    }
  }
}
