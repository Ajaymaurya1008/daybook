internal import Foundation
internal import LocalAuthentication
internal import NitroModules

final class HybridBiometrics: HybridBiometricsSpec {
  static func biometryKind() throws -> BiometryKind {
    let context = LAContext()
    guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil) else { return .none }
    switch context.biometryType {
    case .faceID: return .faceid
    case .touchID: return .touchid
    default:
      if #available(iOS 17.0, *), context.biometryType == .opticID { return .opticid }
      return .none
    }
  }

  static func isDeviceSecure() throws -> Bool {
    LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil)
  }

  static func authenticate(reason: String) throws -> any Promise<Bool> {
    let context = LAContext()
    var availability: NSError?
    guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &availability) else {
      throw RuntimeError(availability?.localizedDescription ?? "Set a device passcode to use the app lock.")
    }
    let promise = Promise_bool.pending()
    context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { success, error in
      if success {
        promise.resolve(result: true)
        return
      }
      switch (error as? LAError)?.code {
      case .userCancel, .appCancel, .systemCancel, .authenticationFailed, .userFallback, .none:
        promise.resolve(result: false)
      default:
        promise.reject(error: error ?? RuntimeError("Authentication failed."))
      }
    }
    return promise
  }
}
