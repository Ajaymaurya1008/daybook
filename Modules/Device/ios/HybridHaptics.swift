internal import NitroModules
internal import UIKit

final class HybridHaptics: HybridHapticsSpec {
  static func impact(style: HapticImpact) throws {
    let generator = UIImpactFeedbackGenerator(style: style.feedbackStyle)
    generator.impactOccurred()
  }

  static func selection() throws {
    UISelectionFeedbackGenerator().selectionChanged()
  }

  static func notify(kind: HapticNotification) throws {
    UINotificationFeedbackGenerator().notificationOccurred(kind.feedbackType)
  }
}
