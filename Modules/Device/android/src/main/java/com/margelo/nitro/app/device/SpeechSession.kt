package com.margelo.nitro.app.device

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import com.margelo.nitro.core.Promise

/**
 * One listening session on the main Looper, where Android requires SpeechRecognizer to live.
 * Audio goes to the platform recogniser and is not recorded to a file.
 */
class SpeechSession(
  private val locale: String,
  private val promise: Promise<String>,
  private val onPartial: (String) -> Unit,
  private val onFinish: (SpeechSession) -> Unit,
) : RecognitionListener {
  private var recognizer: SpeechRecognizer? = null
  private var transcript = ""
  private var settled = false

  fun start() {
    val context = DeviceModule.applicationContext
    val onDevice = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && SpeechRecognizer.isOnDeviceRecognitionAvailable(context)
    val created = if (onDevice) SpeechRecognizer.createOnDeviceSpeechRecognizer(context) else SpeechRecognizer.createSpeechRecognizer(context)
    recognizer = created
    created.setRecognitionListener(this)
    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
      .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      .putExtra(RecognizerIntent.EXTRA_LANGUAGE, locale.replace('_', '-'))
      .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
      .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
      .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1800L)
    created.startListening(intent)
  }

  fun stop() {
    recognizer?.stopListening()
  }

  fun cancel() {
    finish(Result.success(transcript))
  }

  fun fail(error: Throwable) {
    finish(Result.failure(error))
  }

  override fun onPartialResults(partialResults: Bundle?) {
    val text = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: return
    transcript = text
    onPartial(text)
  }

  override fun onResults(results: Bundle?) {
    val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
    if (text != null) transcript = text
    finish(Result.success(transcript))
  }

  override fun onError(error: Int) {
    when (error) {
      // Silence or nothing understood: an empty transcript is clearer than an error.
      SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> finish(Result.success(transcript))
      SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> finish(Result.failure(SecurityException("Microphone permission is needed.")))
      SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> finish(Result.failure(IllegalStateException("Speech recognition for this language needs a network connection on this device.")))
      else -> if (transcript.isNotEmpty()) finish(Result.success(transcript)) else finish(Result.failure(IllegalStateException("Speech recognition failed (code $error).")))
    }
  }

  private fun finish(result: Result<String>) {
    if (settled) return
    settled = true
    recognizer?.destroy()
    recognizer = null
    result.fold({ promise.resolve(it) }, { promise.reject(it) })
    onFinish(this)
  }

  override fun onReadyForSpeech(params: Bundle?) = Unit
  override fun onBeginningOfSpeech() = Unit
  override fun onRmsChanged(rmsdB: Float) = Unit
  override fun onBufferReceived(buffer: ByteArray?) = Unit
  override fun onEndOfSpeech() = Unit
  override fun onEvent(eventType: Int, params: Bundle?) = Unit
}
