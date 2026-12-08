internal import Foundation
internal import NitroModules
internal import UIKit

/// Forwards background and foreground transitions to JavaScript.
final class HybridAppLifecycle: HybridAppLifecycleSpec {
  private static var listener: (any Callback<(Bool), Void>)?
  private static var observers: [NSObjectProtocol] = []
  private static var foreground = true

  static func isForeground() throws -> Bool {
    foreground
  }

  static func setListener(onChange: any Callback<(Bool), Void>) throws {
    listener = onChange
    guard observers.isEmpty else { return }
    let center = NotificationCenter.default
    observers = [
      center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { _ in
        foreground = false
        listener?(false)
      },
      center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { _ in
        foreground = true
        listener?(true)
      },
    ]
  }
}
