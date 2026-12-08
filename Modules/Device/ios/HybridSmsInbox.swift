internal import Foundation
internal import NitroModules

/// iOS gives third-party apps no access to SMS, so this reports the capability as unsupported.
final class HybridSmsInbox: HybridSmsInboxSpec {
  static var isSupported: Bool { false }

  static func permissionState() throws -> any Promise<PermissionState> {
    return .resolved(with: .denied)
  }

  static func requestPermission() throws -> any Promise<Bool> {
    return .resolved(with: false)
  }

  static func read(since: Double, limit: Double) throws -> any Promise<[SmsMessage]> {
    throw RuntimeError("iOS does not let apps read SMS messages.")
  }
}
