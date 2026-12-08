internal import AVFoundation
internal import Foundation
internal import NitroModules
internal import Speech

/// One listening session. Lives on the main queue: it is started there, and the recogniser
/// delivers results there because its `queue` is `.main`. Audio buffers go straight to the
/// recogniser and are never written to disk.
final class SpeechSession {
  private let engine = AVAudioEngine()
  private let recognizer: SFSpeechRecognizer
  private let request = SFSpeechAudioBufferRecognitionRequest()
  private var task: SFSpeechRecognitionTask?
  private var promise: Promise_swift__String?
  private let onPartial: (String) -> Void
  private var transcript = ""
  private var silenceTimer: Timer?
  private var limitTimer: Timer?
  var onFinish: (() -> Void)?

  /// A pause this long after speech ends the utterance, like the system dictation UI.
  private static let silenceInterval: TimeInterval = 1.8
  private static let maximumDuration: TimeInterval = 45

  init(recognizer: SFSpeechRecognizer, promise: Promise_swift__String, onPartial: @escaping (String) -> Void) {
    self.recognizer = recognizer
    self.promise = promise
    self.onPartial = onPartial
  }

  func start() throws {
    recognizer.queue = .main
    request.shouldReportPartialResults = true
    request.taskHint = .dictation
    if recognizer.supportsOnDeviceRecognition {
      request.requiresOnDeviceRecognition = true
    }
    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.record, mode: .measurement, options: .duckOthers)
    try session.setActive(true, options: .notifyOthersOnDeactivation)
    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else {
      throw RuntimeError("No microphone input is available.")
    }
    input.installTap(onBus: 0, bufferSize: 1024, format: format) { [request] buffer, _ in
      request.append(buffer)
    }
    engine.prepare()
    try engine.start()
    task = recognizer.recognitionTask(with: request) { [weak self] result, error in
      self?.handle(result: result, error: error)
    }
    limitTimer = Timer.scheduledTimer(withTimeInterval: Self.maximumDuration, repeats: false) { [weak self] _ in
      self?.stop()
    }
  }

  /// Ends audio input. The recogniser then delivers a final result, which settles the promise.
  func stop() {
    guard engine.isRunning else { return }
    silenceTimer?.invalidate()
    limitTimer?.invalidate()
    engine.stop()
    engine.inputNode.removeTap(onBus: 0)
    request.endAudio()
  }

  /// Stops immediately without waiting for a final result.
  func cancel() {
    stop()
    task?.cancel()
    finish(.success(transcript))
  }

  private func handle(result: SFSpeechRecognitionResult?, error: Error?) {
    if let result {
      transcript = result.bestTranscription.formattedString
      onPartial(transcript)
      if result.isFinal {
        finish(.success(transcript))
        return
      }
      silenceTimer?.invalidate()
      silenceTimer = Timer.scheduledTimer(withTimeInterval: Self.silenceInterval, repeats: false) { [weak self] _ in
        self?.stop()
      }
    }
    if let error {
      // When audio ends with nothing recognised, Speech reports "no speech detected"; an empty
      // transcript tells the caller that more clearly than an error.
      let code = (error as NSError).code
      if !transcript.isEmpty || code == 1110 || code == 216 {
        finish(.success(transcript))
      } else {
        finish(.failure(error))
      }
    }
  }

  private func finish(_ result: Result<String, Error>) {
    guard let promise else { return }
    self.promise = nil
    silenceTimer?.invalidate()
    limitTimer?.invalidate()
    if engine.isRunning {
      engine.stop()
      engine.inputNode.removeTap(onBus: 0)
    }
    task = nil
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    switch result {
    case .success(let text): promise.resolve(result: text)
    case .failure(let error): promise.reject(error: error)
    }
    onFinish?()
  }
}
