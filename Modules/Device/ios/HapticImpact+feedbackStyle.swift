internal import UIKit

extension HapticImpact {
  var feedbackStyle: UIImpactFeedbackGenerator.FeedbackStyle {
    switch self {
    case .light: return .light
    case .medium: return .medium
    case .heavy: return .heavy
    case .soft: return .soft
    case .rigid: return .rigid
    }
  }
}
