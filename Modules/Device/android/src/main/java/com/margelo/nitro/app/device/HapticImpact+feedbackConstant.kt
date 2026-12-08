package com.margelo.nitro.app.device

import android.view.HapticFeedbackConstants

internal fun HapticImpact.feedbackConstant(): Int = when (this) {
  HapticImpact.LIGHT, HapticImpact.SOFT -> HapticFeedbackConstants.KEYBOARD_TAP
  HapticImpact.MEDIUM -> HapticFeedbackConstants.CONTEXT_CLICK
  HapticImpact.HEAVY, HapticImpact.RIGID -> HapticFeedbackConstants.LONG_PRESS
}
