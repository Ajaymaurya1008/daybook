import { useState, type ReactNode } from 'react'
import { ScrollView, ScrollViewContent, TextInput, View, useKeyboardInset, useSafeAreaInsets } from 'nitro-ui-renderer'
import { formatMoney, parseAmount } from '../domain/money'
import { categoryHues, radius, space, usePalette, useTheme, type CategoryHue } from '../theme'
import type { IconName } from '../ui/icons'
import { Icon, Pressable, Stack, Txt } from '../ui/primitives'
import { ModalHeader } from './ModalHeader'

/** A sheet-presented form: header with close and save, a keyboard-aware scroll body, and overlays. */
export function FormScreen({ title, onClose, onSave, saveLabel = 'Save', children, overlays }: { title: string; onClose: () => void; onSave?: () => void; saveLabel?: string; children: ReactNode; overlays?: ReactNode }) {
  const palette = usePalette()
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardInset()
  return (
    <View layout={{ flex: 1 }} style={{ background: palette.canvas }}>
      <ModalHeader
        title={title}
        onClose={onClose}
        trailing={
          onSave === undefined ? undefined : (
            <Pressable onPress={onSave} haptic="medium" layout={{ height: 34, paddingHorizontal: space.lg, justifyContent: 'center' }} style={{ background: palette.accent, cornerRadius: 17 }}>
              <Txt variant="callout" weight="semibold" tone="onAccent" lines={1}>
                {saveLabel}
              </Txt>
            </Pressable>
          )
        }
      />
      <ScrollView showsVerticalScrollIndicator={false}>
        <ScrollViewContent layout={{ paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: Math.max(keyboard, insets.bottom) + 48, gap: space.xl }}>{children}</ScrollViewContent>
      </ScrollView>
      {overlays}
    </View>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <Stack gap={space.sm}>
      <Txt variant="caption" tone="secondary" lines={1}>
        {label.toUpperCase()}
      </Txt>
      {children}
      {hint !== undefined && (
        <Txt variant="caption" tone="tertiary">
          {hint}
        </Txt>
      )}
    </Stack>
  )
}

export function TextField({ value, placeholder, onChange, revision = 0 }: { value: string; placeholder?: string; onChange: (text: string) => void; revision?: number }) {
  const palette = usePalette()
  return <TextInput key={revision} defaultValue={value} placeholder={placeholder} onTextChanged={(change) => onChange(change.text)} layout={{ height: 48, paddingHorizontal: space.md }} style={{ background: palette.surface, cornerRadius: radius.md }} />
}

/** Rupee amount entry. Accepts shorthand such as "15k" or "1.5 lakh" and echoes the parsed value. */
export function AmountField({ value, onChange, placeholder = '0', revision = 0 }: { value: number | undefined; onChange: (paise: number | undefined) => void; placeholder?: string; revision?: number }) {
  const palette = usePalette()
  const [text, setText] = useState(value === undefined ? '' : String(value / 100))
  const parsed = parseAmount(text)
  return (
    <Stack gap={4}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', height: 52, paddingLeft: space.md }} style={{ background: palette.surface, cornerRadius: radius.md }}>
        <Txt variant="title3" tone="tertiary" lines={1}>
          ₹
        </Txt>
        <TextInput
          key={revision}
          defaultValue={value === undefined ? '' : String(value / 100)}
          placeholder={placeholder}
          onTextChanged={(change) => {
            setText(change.text)
            onChange(parseAmount(change.text))
          }}
          layout={{ flex: 1, height: 52, paddingHorizontal: space.sm }}
        />
      </View>
      {text.length > 0 && (
        <Txt variant="caption" tone={parsed === undefined ? 'negative' : 'tertiary'} lines={1}>
          {parsed === undefined ? 'Could not read that amount' : formatMoney(parsed)}
        </Txt>
      )}
    </Stack>
  )
}

export function OptionRow<T extends string | number>({ options, value, onChange }: { options: readonly { value: T; label: string }[]; value: T; onChange: (value: T) => void }) {
  const palette = usePalette()
  return (
    <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
      {options.map((option) => {
        const selected = option.value === value
        return (
          <Pressable key={String(option.value)} onPress={() => onChange(option.value)} haptic="selection" layout={{ height: 34, paddingHorizontal: space.md, justifyContent: 'center', borderWidth: 1 }} style={{ background: selected ? palette.accentSoft : palette.surface, borderColor: selected ? palette.accent : palette.hairline, cornerRadius: 17 }}>
            <Txt variant="callout" weight="medium" color={selected ? palette.accent : palette.textSecondary} lines={1}>
              {option.label}
            </Txt>
          </Pressable>
        )
      })}
    </View>
  )
}

export const pickableIcons: IconName[] = ['piggy-bank', 'plane', 'house', 'car', 'graduation-cap', 'laptop', 'smartphone', 'gift', 'heart-pulse', 'baby', 'shield-check', 'trending-up', 'target', 'shopping-bag', 'utensils', 'coffee', 'music', 'dumbbell', 'paw-print', 'shirt', 'book-open', 'briefcase', 'landmark', 'wallet', 'credit-card', 'banknote', 'zap', 'wifi-off', 'tv', 'gamepad-2', 'pill', 'scissors', 'wrench', 'bus', 'train-front', 'fuel', 'popcorn', 'clapperboard', 'sparkles', 'tag']

export function IconPicker({ value, hue, onChange }: { value: IconName; hue: CategoryHue; onChange: (icon: IconName) => void }) {
  const theme = useTheme()
  const color = theme.hue(hue)
  return (
    <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
      {pickableIcons.map((icon) => {
        const selected = icon === value
        return (
          <Pressable key={icon} onPress={() => onChange(icon)} haptic="selection" layout={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: selected ? 1.5 : 0 }} style={{ background: selected ? theme.palette.surfaceRaised : theme.palette.surface, borderColor: color, cornerRadius: 12 }}>
            <Icon name={icon} size={20} color={selected ? color : theme.palette.textSecondary} />
          </Pressable>
        )
      })}
    </View>
  )
}

export function HuePicker({ value, onChange }: { value: CategoryHue; onChange: (hue: CategoryHue) => void }) {
  const theme = useTheme()
  return (
    <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      {(Object.keys(categoryHues) as CategoryHue[]).map((hue) => (
        <Pressable key={hue} onPress={() => onChange(hue)} haptic="selection" layout={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderWidth: hue === value ? 2 : 0 }} style={{ borderColor: theme.palette.textPrimary, cornerRadius: 17 }}>
          <View layout={{ width: 26, height: 26 }} style={{ background: theme.hue(hue), cornerRadius: 13 }} />
        </Pressable>
      ))}
    </View>
  )
}

/** A tappable row that shows the current value and opens a picker. */
export function PickerRow({ icon, label, value, onPress }: { icon: IconName; label: string; value: string; onPress: () => void }) {
  const palette = usePalette()
  return (
    <Pressable onPress={onPress} pressedScale={0.99} layout={{ flexDirection: 'row', alignItems: 'center', gap: space.md, height: 52, paddingHorizontal: space.md }} style={{ background: palette.surface, cornerRadius: radius.md }}>
      <Icon name={icon} size={18} color={palette.textSecondary} />
      <Txt variant="body" tone="secondary" lines={1} layout={{ flex: 1 }}>
        {label}
      </Txt>
      <Txt variant="bodyMedium" lines={1}>
        {value}
      </Txt>
      <Icon name="chevron-right" size={16} color={palette.textTertiary} />
    </Pressable>
  )
}
