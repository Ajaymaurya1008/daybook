import { useSafeAreaInsets } from 'nitro-ui-renderer'
import { usePalette, withAlpha } from '../theme'
import { Icon, Pressable } from '../ui/primitives'

/** The add-expense quick action, floating above the tab bar on primary screens. */
export function Fab({ onPress, onLongPress }: { onPress: () => void; onLongPress?: () => void }) {
  const palette = usePalette()
  const insets = useSafeAreaInsets()
  return (
    <Pressable
      mode="press"
      onPress={onPress}
      onLongPress={onLongPress}
      haptic="medium"
      pressedScale={0.9}
      layout={{ position: 'absolute', right: 20, bottom: insets.bottom + 16, width: 60, height: 60, alignItems: 'center', justifyContent: 'center' }}
      style={{
        background: { type: 'linear-gradient', colors: [palette.accentStrong, palette.accent], start: { x: 0, y: 0 }, end: { x: 1, y: 1 } },
        cornerRadius: 30,
        boxShadow: [
          { offsetX: 0, offsetY: 10, blurRadius: 24, color: withAlpha(palette.accent, palette.scheme === 'dark' ? 0.35 : 0.4) },
          { offsetX: 0, offsetY: 2, blurRadius: 6, color: 'rgba(0,0,0,0.25)' },
        ],
      }}
    >
      <Icon name="plus" size={28} color={palette.textOnAccent} />
    </Pressable>
  )
}
