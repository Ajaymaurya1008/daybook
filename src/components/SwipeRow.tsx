import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { GestureRecognizerState, PanGestureRecognizer, View, type ViewSpec } from 'nitro-ui-renderer'
import { haptic } from '../platform/haptics'
import { usePalette } from '../theme'
import { Icon, Pressable, Txt, type IconName } from '../ui/primitives'

export interface SwipeAction {
  label: string
  icon: IconName
  color: string
  onPress: () => void
}

const ACTION_WIDTH = 76

/**
 * Horizontal swipe to reveal row actions. A pan only begins when the drag is mostly horizontal,
 * so vertical scrolling in the list is unaffected. The row closes again whenever its item changes,
 * because list cells are recycled between items.
 */
export function SwipeRow({ itemKey, children, leading = [], trailing = [] }: { itemKey: string; children: ReactNode; leading?: SwipeAction[]; trailing?: SwipeAction[] }) {
  const palette = usePalette()
  const content = useRef<ViewSpec | null>(null)
  const offset = useRef(0)
  const actions = useRef({ leading, trailing })
  actions.current = { leading, trailing }

  const settle = (target: number) => {
    const view = content.current
    offset.current = target
    if (view === null) return
    view.animateSpring(0.4, 0.86, () => view.setTranslation(target, 0, 0)).startAnimation()
  }

  useEffect(() => {
    offset.current = 0
    content.current?.setTranslation(0, 0, 0)
  }, [itemKey])

  const pan = useMemo(() => {
    const recognizer = new PanGestureRecognizer()
    let start = 0
    let crossed = false
    recognizer.gestureRecognizerShouldBegin = (gesture, view) => {
      const velocity = gesture.velocity(view)
      return Math.abs(velocity.x) > Math.abs(velocity.y) * 1.4
    }
    recognizer.onPan = (gesture, view) => {
      const { leading: lead, trailing: trail } = actions.current
      const maxRight = lead.length * ACTION_WIDTH
      const maxLeft = -trail.length * ACTION_WIDTH
      const translation = gesture.translation(view).x
      if (gesture.state === GestureRecognizerState.Began) {
        start = offset.current
        crossed = false
        return
      }
      if (gesture.state === GestureRecognizerState.Changed) {
        let next = start + translation
        if (next > maxRight) next = maxRight + (next - maxRight) * 0.25
        if (next < maxLeft) next = maxLeft + (next - maxLeft) * 0.25
        const nowCrossed = Math.abs(next) > ACTION_WIDTH * 0.6
        if (nowCrossed !== crossed) {
          crossed = nowCrossed
          if (nowCrossed) haptic.selection()
        }
        content.current?.setTranslation(next, 0, 0)
        return
      }
      if (gesture.state === GestureRecognizerState.Ended || gesture.state === GestureRecognizerState.Cancelled) {
        const next = start + translation
        const velocity = gesture.velocity(view).x
        if (next > ACTION_WIDTH * 0.6 && maxRight > 0 && velocity > -200) settle(maxRight)
        else if (next < -ACTION_WIDTH * 0.6 && maxLeft < 0 && velocity < 200) settle(maxLeft)
        else settle(0)
      }
    }
    return [recognizer]
  }, [])

  const renderActions = (items: SwipeAction[], side: 'leading' | 'trailing') => (
    <View layout={{ position: 'absolute', top: 0, bottom: 0, [side === 'leading' ? 'left' : 'right']: 0, flexDirection: 'row' }}>
      {items.map((action) => (
        <Pressable
          key={action.label}
          onPress={() => {
            settle(0)
            action.onPress()
          }}
          pressedScale={0.92}
          layout={{ width: ACTION_WIDTH, alignItems: 'center', justifyContent: 'center', gap: 4 }}
          style={{ background: action.color }}
        >
          <Icon name={action.icon} size={20} color="#FFFFFF" />
          <Txt variant="micro" color="#FFFFFF" lines={1}>
            {action.label}
          </Txt>
        </Pressable>
      ))}
    </View>
  )

  return (
    <View layout={{ overflow: 'hidden' }}>
      {leading.length > 0 && renderActions(leading, 'leading')}
      {trailing.length > 0 && renderActions(trailing, 'trailing')}
      <View
        ref={(view: ViewSpec | null) => {
          content.current = view
        }}
        gestureRecognizers={pan}
        style={{ background: palette.surface }}
      >
        {children}
      </View>
    </View>
  )
}

