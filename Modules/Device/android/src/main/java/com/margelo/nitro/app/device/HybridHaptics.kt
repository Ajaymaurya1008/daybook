package com.margelo.nitro.app.device

class HybridHaptics : HybridHapticsSpec() {
  companion object : HybridHapticsSpec.Companion {
    override fun impact(style: HapticImpact) {
      perform(style.feedbackConstant())
    }

    override fun selection() {
      perform(android.view.HapticFeedbackConstants.CLOCK_TICK)
    }

    override fun notify(kind: HapticNotification) {
      perform(kind.feedbackConstant())
    }

    private fun perform(constant: Int) {
      val view = DeviceModule.currentActivity?.window?.decorView ?: return
      view.performHapticFeedback(constant)
    }
  }
}
