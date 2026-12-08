internal import Foundation
internal import UserNotifications

extension NotificationRequest {
  /// A calendar trigger, so repeats follow the user's local time across daylight-saving changes.
  var trigger: UNCalendarNotificationTrigger {
    let date = Date(timeIntervalSince1970: fireAt / 1000)
    let calendar = Calendar.current
    switch repeats {
    case .never:
      let components = calendar.dateComponents([.year, .month, .day, .hour, .minute, .second], from: date)
      return UNCalendarNotificationTrigger(dateMatching: components, repeats: false)
    case .daily:
      return UNCalendarNotificationTrigger(dateMatching: calendar.dateComponents([.hour, .minute], from: date), repeats: true)
    case .weekly:
      return UNCalendarNotificationTrigger(dateMatching: calendar.dateComponents([.weekday, .hour, .minute], from: date), repeats: true)
    }
  }
}
