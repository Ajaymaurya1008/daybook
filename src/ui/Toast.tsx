import { useEffect } from 'react'
import { View, useSafeAreaInsets, type ViewSpec } from 'nitro-ui-renderer'
import { createStore, useStore } from '../state/store'
import { radius, space, usePalette } from '../theme'
import { Icon, Pressable, Txt, type IconName } from './primitives'

export interface ToastMessage {
  id: number
  message: string
  icon?: IconName
  tone?: 'neutral' | 'positive' | 'negative'
  action?: { label: string; onPress: () => void }
  durationMs?: number
}

const toastStore = createStore<ToastMessage | undefined>(undefined)
let nextId = 1

/** Shows a short confirmation at the bottom of the current screen, optionally with an Undo action. */
export function showToast(toast: Omit<ToastMessage, 'id'>): void {
  toastStore.set({ ...toast, id: nextId++ })
}

export function dismissToast(): void {
  toastStore.set(undefined)
}

/** Rendered by every screen scaffold so toasts appear above the current content. */
export function ToastHost({ bottomOffset = 90 }: { bottomOffset?: number }) {
  const toast = useStore(toastStore)
  const palette = usePalette()
  const insets = useSafeAreaInsets()
  useEffect(() => {
    if (toast === undefined) return
    const timer = setTimeout(() => {
      if (toastStore.get()?.id === toast.id) toastStore.set(undefined)
    }, toast.durationMs ?? (toast.action === undefined ? 2600 : 5000))
    return () => clearTimeout(timer)
  }, [toast])
  if (toast === undefined) return null
  const iconColor = toast.tone === 'positive' ? palette.positive : toast.tone === 'negative' ? palette.negative : palette.accent
  const background = palette.scheme === 'dark' ? '#26262F' : '#1C1C22'
  return (
    <View
      key={toast.id}
      ref={(view: ViewSpec | null) => {
        if (view === null || view.opacity > 0.5) return
        view.animateSpring(0.45, 0.8, () => {
          view.opacity = 1
          view.setTranslation(0, 0, 0)
        }).startAnimation()
      }}
      layout={{ position: 'absolute', left: space.lg, right: space.lg, bottom: insets.bottom + bottomOffset, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, paddingHorizontal: space.lg }}
      style={{ background, cornerRadius: radius.lg, opacity: 0, translateY: 24, boxShadow: [{ offsetX: 0, offsetY: 8, blurRadius: 24, color: 'rgba(0,0,0,0.3)' }] }}
    >
      <Icon name={toast.icon ?? 'circle-check'} size={18} color={iconColor} />
      <Txt variant="callout" color="#F3F3F6" layout={{ flex: 1 }} lines={2}>
        {toast.message}
      </Txt>
      {toast.action !== undefined && (
        <Pressable
          onPress={() => {
            toast.action?.onPress()
            toastStore.set(undefined)
          }}
          pressedScale={0.94}
          layout={{ paddingHorizontal: space.sm, paddingVertical: 4 }}
        >
          <Txt variant="callout" weight="semibold" color={palette.scheme === 'dark' ? palette.accent : '#B4A8FF'} lines={1}>
            {toast.action.label}
          </Txt>
        </Pressable>
      )}
    </View>
  )
}
