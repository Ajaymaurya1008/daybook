internal import Foundation
internal import NitroModules
internal import Security

/// Keychain-backed storage for small secrets. Items stay on this device and are excluded from
/// iCloud and device-transfer backups.
///
/// Simulator dev builds are unsigned (the NitroUI CLI builds with CODE_SIGNING_ALLOWED=NO), and an
/// app without entitlements gets errSecMissingEntitlement from the Keychain. Only in simulator
/// builds, that case falls back to a file in the app's Library folder. Device builds are always
/// signed, so they never compile or take that path.
final class HybridSecureStore: HybridSecureStoreSpec {
  private static let service = "app.daybook.secure-store"
  private static let queue = DispatchQueue(label: "app.daybook.secure-store")

  private static func baseQuery(_ key: String) -> [String: Any] {
    [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: key,
    ]
  }

  static func set(key: String, value: String) throws -> any Promise<Void> {
    let promise = Promise_void.pending()
    queue.async {
      SecItemDelete(baseQuery(key) as CFDictionary)
      var item = baseQuery(key)
      item[kSecValueData as String] = Data(value.utf8)
      item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
      let status = SecItemAdd(item as CFDictionary, nil)
      #if targetEnvironment(simulator)
      if status == errSecMissingEntitlement {
        SimulatorFallback.write(key, value)
        promise.resolve()
        return
      }
      #endif
      if status == errSecSuccess {
        promise.resolve()
      } else {
        promise.reject(error: RuntimeError("The Keychain refused to save the item (status \(status))."))
      }
    }
    return promise
  }

  static func get(key: String) throws -> any Promise<String?> {
    let promise = Promise_swift__Optional_swift__String_.pending()
    queue.async {
      var lookup = baseQuery(key)
      lookup[kSecReturnData as String] = true
      lookup[kSecMatchLimit as String] = kSecMatchLimitOne
      var result: AnyObject?
      let status = SecItemCopyMatching(lookup as CFDictionary, &result)
      switch status {
      case errSecSuccess:
        promise.resolve(result: (result as? Data).flatMap { String(data: $0, encoding: .utf8) })
      case errSecItemNotFound:
        promise.resolve(result: nil)
      #if targetEnvironment(simulator)
      case errSecMissingEntitlement:
        promise.resolve(result: SimulatorFallback.read(key))
      #endif
      default:
        promise.reject(error: RuntimeError("The Keychain could not read the item (status \(status))."))
      }
    }
    return promise
  }

  static func remove(key: String) throws -> any Promise<Void> {
    let promise = Promise_void.pending()
    queue.async {
      let status = SecItemDelete(baseQuery(key) as CFDictionary)
      #if targetEnvironment(simulator)
      SimulatorFallback.write(key, nil)
      if status == errSecMissingEntitlement {
        promise.resolve()
        return
      }
      #endif
      if status == errSecSuccess || status == errSecItemNotFound {
        promise.resolve()
      } else {
        promise.reject(error: RuntimeError("The Keychain could not delete the item (status \(status))."))
      }
    }
    return promise
  }
}

#if targetEnvironment(simulator)
/// Development-only stand-in for the Keychain in unsigned simulator builds. Not secure storage.
private enum SimulatorFallback {
  private static var url: URL {
    let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    return folder.appendingPathComponent("simulator-secure-store.json")
  }

  private static func load() -> [String: String] {
    guard let data = try? Data(contentsOf: url) else { return [:] }
    return (try? JSONDecoder().decode([String: String].self, from: data)) ?? [:]
  }

  static func read(_ key: String) -> String? {
    load()[key]
  }

  static func write(_ key: String, _ value: String?) {
    var items = load()
    items[key] = value
    if let data = try? JSONEncoder().encode(items) {
      try? data.write(to: url, options: .atomic)
    }
    NSLog("[SecureStore] Simulator build without Keychain entitlements: using a development file instead of the Keychain.")
  }
}
#endif
