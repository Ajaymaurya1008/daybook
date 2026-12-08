import { useMemo, useRef, type ReactNode } from 'react'
import {
  AnimationCurve,
  GestureRecognizerState,
  LongPressGestureRecognizer,
  TapGestureRecognizer,
  View,
  type StyleProps,
  type ViewSpec,
} from 'nitro-ui-renderer'
import type { LayoutStyleProps } from './types'
import { haptic, type HapticKind } from '../platform/haptics'

export interface PressableProps {
  children?: ReactNode
  onPress?: () => void
  /** Fired after the finger rests for `longPressDelay` ms. Suppresses `onPress` for that touch. */
  onLongPress?: () => void
  longPressDelay?: number
  /** Scale while pressed. 1 disables the scale effect. */
  pressedScale?: number
  /** Opacity while pressed. */
  pressedOpacity?: number
  haptic?: HapticKind | false
  disabled?: boolean
  /**
   * `tap` (default) uses native tap and long-press recognizers that fail as soon as the finger
   * moves, so scrolls and swipes win; feedback plays as a short pulse when the tap lands.
   * `press` gives instant press-in feedback but owns the touch from touch-down: a scroll view under
   * it cannot scroll, and lifting after a drag still presses. Use it only outside scrolling content.
   */
  mode?: 'press' | 'tap'
  layout?: LayoutStyleProps
  style?: StyleProps
}

/**
 * The single touchable primitive. A zero-delay long-press recognizer gives immediate press-in
 * feedback (scale and dim with a spring release) and reports the press on lift, which matches
 * how native buttons feel on both platforms.
 */
export function Pressable({
  children,
  onPress,
  onLongPress,
  longPressDelay = 450,
  pressedScale = 0.97,
  pressedOpacity = 1,
  haptic: hapticKind = 'light',
  disabled = false,
  mode = 'tap',
  layout,
  style,
}: PressableProps) {
  const latest = useRef({ onPress, onLongPress, longPressDelay, pressedScale, pressedOpacity, hapticKind, disabled, baseOpacity: style?.opacity ?? 1 })
  latest.current = { onPress, onLongPress, longPressDelay, pressedScale, pressedOpacity, hapticKind, disabled, baseOpacity: style?.opacity ?? 1 }

  const recognizers = useMemo(() => {
    const recognizer = new LongPressGestureRecognizer()
    recognizer.minimumPressDuration = 0
    recognizer.allowableMovement = 12
    let timer: ReturnType<typeof setTimeout> | undefined
    let longPressed = false
    const animateTo = (view: ViewSpec, pressed: boolean) => {
      const { pressedScale: scale, pressedOpacity: opacity, baseOpacity } = latest.current
      const target = pressed ? scale : 1
      const animator = pressed
        ? view.animate(0.12, AnimationCurve.EaseOut, () => {
            view.setScale(target, target, 1)
            if (opacity !== 1) view.opacity = baseOpacity * opacity
          })
        : view.animateSpring(0.42, 0.62, () => {
            view.setScale(1, 1, 1)
            if (opacity !== 1) view.opacity = baseOpacity
          })
      animator.startAnimation()
    }

    recognizer.onLongPress = ({ state }, view) => {
      const current = latest.current
      if (current.disabled) return
      if (state === GestureRecognizerState.Began) {
        longPressed = false
        animateTo(view, true)
        if (current.onLongPress !== undefined) {
          timer = setTimeout(() => {
            longPressed = true
            haptic.medium()
            latest.current.onLongPress?.()
            animateTo(view, false)
          }, current.longPressDelay)
        }
        return
      }
      if (state === GestureRecognizerState.Ended || state === GestureRecognizerState.Cancelled || state === GestureRecognizerState.Failed) {
        if (timer !== undefined) clearTimeout(timer)
        timer = undefined
        if (!longPressed) animateTo(view, false)
        if (state === GestureRecognizerState.Ended && !longPressed) {
          if (current.hapticKind !== false) haptic[current.hapticKind]()
          current.onPress?.()
        }
      }
    }
    return [recognizer]
  }, [])

  const tapRecognizers = useMemo(() => {
    const tap = new TapGestureRecognizer()
    tap.onTap = (_, view) => {
      const current = latest.current
      if (current.disabled) return
      const scale = current.pressedScale
      view.animate(0.08, AnimationCurve.EaseOut, () => view.setScale(scale, scale, 1)).startAnimation()
      setTimeout(() => view.animateSpring(0.4, 0.6, () => view.setScale(1, 1, 1)).startAnimation(), 80)
      if (current.hapticKind !== false) haptic[current.hapticKind]()
      current.onPress?.()
    }
    const hold = new LongPressGestureRecognizer()
    hold.minimumPressDuration = 0.42
    hold.onLongPress = ({ state }) => {
      const current = latest.current
      if (current.disabled || state !== GestureRecognizerState.Began) return
      haptic.medium()
      current.onLongPress?.()
    }
    return [tap, hold]
  }, [])

  return (
    <View layout={layout} style={style} gestureRecognizers={onPress === undefined && onLongPress === undefined ? undefined : mode === 'tap' ? (onLongPress === undefined ? tapRecognizers.slice(0, 1) : tapRecognizers) : recognizers}>
      {children}
    </View>
  )
}
