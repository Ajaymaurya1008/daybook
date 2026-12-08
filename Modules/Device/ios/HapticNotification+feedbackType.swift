internal import UIKit

extension HapticNotification {
  var feedbackType: UINotificationFeedbackGenerator.FeedbackType {
    switch self {
    case .success: return .success
    case .warning: return .warning
    case .error: return .error
    }
  }
}
