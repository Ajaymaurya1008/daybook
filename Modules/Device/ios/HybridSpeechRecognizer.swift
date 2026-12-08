internal import AVFoundation
internal import Foundation
internal import NitroModules
internal import Speech

final class HybridSpeechRecognizer: HybridSpeechRecognizerSpec {
  /// The active session. Only touched on the main queue.
  private static var session: SpeechSession?

  static func isAvailable(locale: String) throws -> Bool {
    // `isAvailable` on a just-created recognizer can read false until it has checked the network or
    // on-device assets, so report whether the locale is supported; `listen` throws if it can't run.
    SFSpeechRecognizer(locale: Locale(identifier: locale)) != nil
  }

  static func isOnDevice(locale: String) throws -> Bool {
    SFSpeechRecognizer(locale: Locale(identifier: locale))?.supportsOnDeviceRecognition ?? false
  }

  static func permissionState() throws -> any Promise<PermissionState> {
    return .resolved(with: currentState())
  }

  static func requestPermission() throws -> any Promise<Bool> {
    let promise = Promise_bool.pending()
    SFSpeechRecognizer.requestAuthorization { status in
      guard status == .authorized else {
        promise.resolve(result: false)
        return
      }
      AVAudioSession.sharedInstance().requestRecordPermission { granted in
        promise.resolve(result: granted)
      }
    }
    return promise
  }

  static func listen(locale: String, onPartial: any Callback<(String), Void>) throws -> any Promise<String> {
    guard currentState() == .granted else {
      throw RuntimeError("Microphone and speech recognition permission is needed.")
    }
    guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: locale)), recognizer.isAvailable else {
      throw RuntimeError("Speech recognition is not available for \(locale) right now.")
    }
    let promise = Promise_swift__String.pending()
    DispatchQueue.main.async {
      session?.cancel()
      let next = SpeechSession(recognizer: recognizer, promise: promise) { text in onPartial(text) }
      next.onFinish = { [weak next] in
        if session === next { session = nil }
      }
      session = next
      do {
        try next.start()
      } catch {
        next.cancel()
        promise.reject(error: error)
      }
    }
    return promise
  }

  static func stop() throws {
    DispatchQueue.main.async {
      session?.stop()
    }
  }

  private static func currentState() -> PermissionState {
    let speech = SFSpeechRecognizer.authorizationStatus()
    let microphone = AVAudioSession.sharedInstance().recordPermission
    if speech == .denied || speech == .restricted || microphone == .denied { return .denied }
    if speech == .authorized && microphone == .granted { return .granted }
    return .notdetermined
  }
}
