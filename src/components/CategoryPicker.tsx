import { View } from 'nitro-ui-renderer'
import { listCategories } from '../data/entities'
import type { CategoryKind } from '../domain/types'
import { radius, space, useTheme, withAlpha } from '../theme'
import { HueIcon, Pressable, Txt } from '../ui/primitives'

/** A four-column grid of categories. The selected category gets a tinted outline. */
export function CategoryPicker({ kind, value, onChange, suggestedId }: { kind: CategoryKind; value: string | null; onChange: (id: string) => void; suggestedId?: string | null }) {
  const theme = useTheme()
  const categories = listCategories().filter((category) => category.kind === kind)
  return (
    <View layout={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: space.sm }}>
      {categories.map((category) => {
        const selected = category.id === value
        const color = theme.hue(category.hue)
        return (
          <View key={category.id} layout={{ width: '25%', padding: 2 }}>
            <Pressable
              onPress={() => onChange(category.id)}
              haptic="selection"
              pressedScale={0.92}
              layout={{ alignItems: 'center', gap: 6, paddingVertical: space.sm, paddingHorizontal: 0, borderWidth: 1.5 }}
              style={{ cornerRadius: radius.md, cornerCurve: 'continuous', borderColor: selected ? color : 'rgba(0,0,0,0)', background: selected ? withAlpha(color, theme.scheme === 'dark' ? 0.12 : 0.08) : undefined }}
            >
              <HueIcon icon={category.icon} hue={category.hue} size={42} />
              <Txt variant="micro" weight="medium" tone={selected ? 'primary' : 'secondary'} align="center" lines={2}>
                {category.name}
              </Txt>
              {suggestedId === category.id && !selected && (
                <View layout={{ position: 'absolute', top: 4, right: 10, width: 8, height: 8 }} style={{ background: theme.palette.accent, cornerRadius: 4 }} />
              )}
            </Pressable>
          </View>
        )
      })}
    </View>
  )
}
