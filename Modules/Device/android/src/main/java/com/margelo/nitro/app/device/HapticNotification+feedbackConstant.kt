package com.margelo.nitro.app.device

import android.os.Build
import android.view.HapticFeedbackConstants

internal fun HapticNotification.feedbackConstant(): Int = when (this) {
  HapticNotification.SUCCESS ->
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.CONTEXT_CLICK
  HapticNotification.WARNING -> HapticFeedbackConstants.LONG_PRESS
  HapticNotification.ERROR ->
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.REJECT else HapticFeedbackConstants.LONG_PRESS
}
