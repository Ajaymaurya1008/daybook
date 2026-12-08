internal import Foundation
internal import NitroModules
internal import UserNotifications

final class HybridLocalNotifications: HybridLocalNotificationsSpec {
  static func permissionState() throws -> any Promise<PermissionState> {
    NotificationPresenter.shared.install()
    let promise = Promise___Device__PermissionState.pending()
    UNUserNotificationCenter.current().getNotificationSettings { settings in
      switch settings.authorizationStatus {
      case .authorized, .provisional, .ephemeral: promise.resolve(result: .granted)
      case .denied: promise.resolve(result: .denied)
      default: promise.resolve(result: .notdetermined)
      }
    }
    return promise
  }

  static func requestPermission() throws -> any Promise<Bool> {
    NotificationPresenter.shared.install()
    let promise = Promise_bool.pending()
    UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { granted, error in
      if let error {
        promise.reject(error: error)
      } else {
        promise.resolve(result: granted)
      }
    }
    return promise
  }

  static func schedule(request: NotificationRequest) throws -> any Promise<Void> {
    NotificationPresenter.shared.install()
    if request.repeats == .never && request.fireAt <= Date().timeIntervalSince1970 * 1000 {
      throw RuntimeError("The notification time \(request.fireAt) is in the past.")
    }
    let content = UNMutableNotificationContent()
    content.title = request.title
    content.body = request.body
    content.sound = .default
    content.threadIdentifier = String(request.id.prefix { $0 != ":" })
    let notification = UNNotificationRequest(identifier: request.id, content: content, trigger: request.trigger)
    let promise = Promise_void.pending()
    UNUserNotificationCenter.current().add(notification) { error in
      if let error {
        promise.reject(error: error)
      } else {
        promise.resolve()
      }
    }
    return promise
  }

  /// Resolves only after removal, so a `schedule` awaited afterwards can't be removed by this call.
  static func cancel(idPrefix: String) throws -> any Promise<Void> {
    let center = UNUserNotificationCenter.current()
    let promise = Promise_void.pending()
    center.getPendingNotificationRequests { requests in
      let ids = requests.map(\.identifier).filter { $0.hasPrefix(idPrefix) }
      center.removePendingNotificationRequests(withIdentifiers: ids)
      promise.resolve()
    }
    return promise
  }

  static func pendingIds() throws -> any Promise<[String]> {
    let promise = Promise_swift__Array_swift__String_.pending()
    UNUserNotificationCenter.current().getPendingNotificationRequests { requests in
      promise.resolve(result: requests.map(\.identifier))
    }
    return promise
  }
}
