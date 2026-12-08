import type { ReactNode } from 'react'
import { Platform } from 'nitro-ui-core'
import { AnimationCurve, Image, View, type StyleProps, type ViewSpec } from 'nitro-ui-renderer'
import type { LayoutStyleProps } from './types'
import { radius, space, useTheme, usePalette, withAlpha, type CategoryHue } from '../theme'
import { icons, type IconName } from './icons'
import { Pressable } from './Pressable'
import { Txt, type TextTone } from './Txt'

export { Txt, Pressable }
export type { IconName }

// Icon ------------------------------------------------------------------------------------------

export function Icon({ name, size = 20, color, layout }: { name: IconName; size?: number; color?: string; layout?: LayoutStyleProps }) {
  const palette = usePalette()
  return <Image image={icons[name]} resizeMode="contain" layout={{ width: size, height: size, ...layout }} style={{ tintColor: color ?? palette.textPrimary }} />
}

// Surfaces --------------------------------------------------------------------------------------

export type SurfaceTone = 'surface' | 'raised' | 'sunken' | 'accent' | 'outline' | 'canvas'

export function Surface({
  children,
  tone = 'surface',
  padding = space.lg,
  cornerRadius = radius.lg,
  layout,
  style,
  onPress,
  onLongPress,
}: {
  children?: ReactNode
  tone?: SurfaceTone
  padding?: number
  cornerRadius?: number
  layout?: LayoutStyleProps
  style?: StyleProps
  onPress?: () => void
  onLongPress?: () => void
}) {
  const palette = usePalette()
  const background =
    tone === 'raised' ? palette.surfaceRaised : tone === 'sunken' ? palette.surfaceSunken : tone === 'accent' ? palette.accentSoft : tone === 'canvas' ? palette.canvas : tone === 'outline' ? undefined : palette.surface
  const surfaceStyle: StyleProps = {
    background,
    cornerRadius,
    cornerCurve: 'continuous',
    borderColor: tone === 'outline' || palette.scheme === 'light' ? palette.hairline : undefined,
    ...style,
  }
  const surfaceLayout: LayoutStyleProps = { padding, borderWidth: tone === 'outline' || palette.scheme === 'light' ? 1 : undefined, ...layout }
  if (onPress !== undefined || onLongPress !== undefined) {
    return (
      <Pressable onPress={onPress} onLongPress={onLongPress} pressedScale={0.985} layout={surfaceLayout} style={surfaceStyle}>
        {children}
      </Pressable>
    )
  }
  return (
    <View layout={surfaceLayout} style={surfaceStyle}>
      {children}
    </View>
  )
}

export function Row({ children, gap = space.sm, align = 'center', justify, layout, style }: { children?: ReactNode; gap?: number; align?: LayoutStyleProps['alignItems']; justify?: LayoutStyleProps['justifyContent']; layout?: LayoutStyleProps; style?: StyleProps }) {
  return (
    <View layout={{ flexDirection: 'row', alignItems: align, justifyContent: justify, gap, ...layout }} style={style}>
      {children}
    </View>
  )
}

export function Stack({ children, gap = space.sm, layout, style }: { children?: ReactNode; gap?: number; layout?: LayoutStyleProps; style?: StyleProps }) {
  return (
    <View layout={{ flexDirection: 'column', gap, ...layout }} style={style}>
      {children}
    </View>
  )
}

export function Spacer({ size, flex }: { size?: number; flex?: boolean }) {
  return <View layout={flex === true ? { flex: 1 } : { width: size ?? space.lg, height: size ?? space.lg }} />
}

export function Divider({ inset = 0, vertical = false }: { inset?: number; vertical?: boolean }) {
  const palette = usePalette()
  return <View layout={vertical ? { width: 1, alignSelf: 'stretch' } : { height: 1, marginLeft: inset }} style={{ background: palette.hairline }} />
}

// Buttons ---------------------------------------------------------------------------------------

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive' | 'tonal'

export function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  icon,
  trailingIcon,
  disabled = false,
  loading = false,
  fill = false,
  layout,
}: {
  title: string
  onPress?: () => void
  variant?: ButtonVariant
  size?: 'sm' | 'md' | 'lg'
  icon?: IconName
  trailingIcon?: IconName
  disabled?: boolean
  loading?: boolean
  fill?: boolean
  layout?: LayoutStyleProps
}) {
  const palette = usePalette()
  const height = size === 'lg' ? 54 : size === 'sm' ? 34 : 44
  const background =
    variant === 'primary' ? palette.accent : variant === 'secondary' ? palette.surfaceRaised : variant === 'tonal' ? palette.accentSoft : variant === 'destructive' ? palette.negativeSoft : undefined
  const foreground =
    variant === 'primary' ? palette.textOnAccent : variant === 'destructive' ? palette.negative : variant === 'tonal' || variant === 'ghost' ? palette.accent : palette.textPrimary
  const inactive = disabled || loading
  return (
    <Pressable
      onPress={inactive ? undefined : onPress}
      haptic={variant === 'primary' ? 'medium' : 'light'}
      layout={{
        height,
        paddingHorizontal: size === 'sm' ? space.md : space.xl,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: space.sm,
        alignSelf: fill ? 'stretch' : undefined,
        // Android measures the label against a zero flex basis and ellipsizes it ("Confir…") even
        // when the button has room, so there the button starts from its content width and grows.
        ...(fill ? (Platform.OS === 'android' ? { flexGrow: 1, flexShrink: 1 } : { flex: 1 }) : undefined),
        ...layout,
      }}
      style={{ background, cornerRadius: height / 2, cornerCurve: 'continuous', opacity: inactive ? 0.45 : 1 }}
    >
      {icon !== undefined && <Icon name={icon} size={size === 'sm' ? 16 : 18} color={foreground} />}
      <Txt variant={size === 'lg' ? 'headline' : size === 'sm' ? 'subhead' : 'bodyMedium'} weight="semibold" color={foreground} lines={1}>
        {loading ? 'Working…' : title}
      </Txt>
      {trailingIcon !== undefined && <Icon name={trailingIcon} size={16} color={foreground} />}
    </Pressable>
  )
}

export function IconButton({
  name,
  onPress,
  size = 40,
  iconSize,
  tone = 'raised',
  color,
  layout,
  badge,
}: {
  name: IconName
  onPress?: () => void
  size?: number
  iconSize?: number
  tone?: 'raised' | 'accent' | 'plain' | 'solid' | 'surface'
  color?: string
  layout?: LayoutStyleProps
  badge?: boolean
}) {
  const palette = usePalette()
  const background = tone === 'raised' ? palette.surfaceRaised : tone === 'surface' ? palette.surface : tone === 'accent' ? palette.accentSoft : tone === 'solid' ? palette.accent : undefined
  const foreground = color ?? (tone === 'accent' ? palette.accent : tone === 'solid' ? palette.textOnAccent : palette.textPrimary)
  return (
    <Pressable onPress={onPress} pressedScale={0.9} layout={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', ...layout }} style={{ background, cornerRadius: size / 2 }}>
      <Icon name={name} size={iconSize ?? Math.round(size * 0.48)} color={foreground} />
      {badge === true && <View layout={{ position: 'absolute', top: size * 0.18, right: size * 0.2, width: 8, height: 8 }} style={{ background: palette.negative, cornerRadius: 4 }} />}
    </Pressable>
  )
}

// Chips and segmented controls --------------------------------------------------------------------

export function Chip({
  label,
  selected = false,
  onPress,
  icon,
  color,
  trailingIcon,
  size = 'md',
}: {
  label: string
  selected?: boolean
  onPress?: () => void
  icon?: IconName
  color?: string
  trailingIcon?: IconName
  size?: 'sm' | 'md'
}) {
  const palette = usePalette()
  const accent = color ?? palette.accent
  const height = size === 'sm' ? 30 : 36
  return (
    <Pressable
      onPress={onPress}
      haptic="selection"
      pressedScale={0.95}
      layout={{ height, paddingHorizontal: size === 'sm' ? 10 : 14, flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1 }}
      style={{
        background: selected ? withAlpha(accent, palette.scheme === 'dark' ? 0.18 : 0.12) : palette.surface,
        borderColor: selected ? withAlpha(accent, 0.5) : palette.hairline,
        cornerRadius: height / 2,
      }}
    >
      {icon !== undefined && <Icon name={icon} size={size === 'sm' ? 14 : 16} color={selected ? accent : palette.textSecondary} />}
      <Txt variant={size === 'sm' ? 'caption' : 'subhead'} color={selected ? accent : palette.textPrimary} lines={1}>
        {label}
      </Txt>
      {trailingIcon !== undefined && <Icon name={trailingIcon} size={14} color={selected ? accent : palette.textTertiary} />}
    </Pressable>
  )
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  layout,
}: {
  options: readonly { value: T; label: string; icon?: IconName }[]
  value: T
  onChange: (value: T) => void
  layout?: LayoutStyleProps
}) {
  const palette = usePalette()
  return (
    <View layout={{ flexDirection: 'row', padding: 3, gap: 2, ...layout }} style={{ background: palette.surfaceSunken, cornerRadius: radius.md, cornerCurve: 'continuous' }}>
      {options.map((option) => {
        const active = option.value === value
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            haptic="selection"
            pressedScale={0.97}
            layout={{ flex: 1, height: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}
            style={{
              background: active ? (palette.scheme === 'dark' ? palette.surfaceRaised : palette.surface) : undefined,
              cornerRadius: radius.md - 3,
              cornerCurve: 'continuous',
              boxShadow: active && palette.scheme === 'light' ? [{ offsetX: 0, offsetY: 1, blurRadius: 3, color: 'rgba(0,0,0,0.08)' }] : undefined,
            }}
          >
            {option.icon !== undefined && <Icon name={option.icon} size={14} color={active ? palette.textPrimary : palette.textSecondary} />}
            <Txt variant="subhead" weight={active ? 'semibold' : 'medium'} tone={active ? 'primary' : 'secondary'} lines={1}>
              {option.label}
            </Txt>
          </Pressable>
        )
      })}
    </View>
  )
}

// Toggles ---------------------------------------------------------------------------------------

export function Switch({ value, onChange, disabled = false }: { value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  const palette = usePalette()
  return (
    <Pressable
      onPress={disabled ? undefined : () => onChange(!value)}
      haptic="selection"
      pressedScale={1}
      layout={{ width: 50, height: 30, padding: 2, justifyContent: 'center' }}
      style={{ background: value ? palette.positive : palette.scheme === 'dark' ? '#2C2C35' : '#E3E3E8', cornerRadius: 15, opacity: disabled ? 0.4 : 1 }}
    >
      <View
        ref={(view: ViewSpec | null) => {
          if (view === null) return
          const target = value ? 20 : 0
          if (view.translation.x === target) return
          view.animateSpring(0.35, 0.75, () => view.setTranslation(target, 0, 0)).startAnimation()
        }}
        layout={{ width: 26, height: 26 }}
        style={{ background: '#FFFFFF', cornerRadius: 13, boxShadow: [{ offsetX: 0, offsetY: 2, blurRadius: 4, color: 'rgba(0,0,0,0.18)' }] }}
      />
    </Pressable>
  )
}

export function Checkbox({ checked, color }: { checked: boolean; color?: string }) {
  const palette = usePalette()
  const fill = color ?? palette.accent
  return (
    <View
      layout={{ width: 22, height: 22, alignItems: 'center', justifyContent: 'center', borderWidth: checked ? 0 : 1.5 }}
      style={{ background: checked ? fill : undefined, borderColor: palette.textTertiary, cornerRadius: 11 }}
    >
      {checked && <Icon name="check" size={14} color={palette.textOnAccent} />}
    </View>
  )
}

// Progress --------------------------------------------------------------------------------------

export function ProgressBar({ ratio, color, height = 6, track, marker }: { ratio: number; color?: string; height?: number; track?: string; marker?: number }) {
  const palette = usePalette()
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0))
  return (
    <View layout={{ height, overflow: 'hidden' }} style={{ background: track ?? palette.surfaceSunken, cornerRadius: height / 2 }}>
      <View layout={{ height, width: `${clamped * 100}%` }} style={{ background: color ?? palette.accent, cornerRadius: height / 2 }} />
      {marker !== undefined && marker > 0 && marker < 1 && (
        <View layout={{ position: 'absolute', top: 0, bottom: 0, left: `${marker * 100}%`, width: 2 }} style={{ background: palette.textTertiary, opacity: 0.6 }} />
      )}
    </View>
  )
}

/** A proportional bar split into coloured segments, used for category share breakdowns. */
export function SegmentBar({ segments, height = 10, gap = 2 }: { segments: { value: number; color: string }[]; height?: number; gap?: number }) {
  const palette = usePalette()
  const total = segments.reduce((sum, segment) => sum + Math.max(0, segment.value), 0)
  if (total <= 0) return <View layout={{ height }} style={{ background: palette.surfaceSunken, cornerRadius: height / 2 }} />
  return (
    <View layout={{ height, flexDirection: 'row', gap, overflow: 'hidden' }} style={{ cornerRadius: height / 2 }}>
      {segments
        .filter((segment) => segment.value > 0)
        .map((segment, index) => (
          <View key={index} layout={{ flex: segment.value / total, minWidth: 3 }} style={{ background: segment.color, cornerRadius: 2 }} />
        ))}
    </View>
  )
}

// Category and badge visuals ------------------------------------------------------------------------

export function HueIcon({ icon, hue, size = 40, iconSize, rounded = 'squircle' }: { icon: IconName; hue: CategoryHue | string; size?: number; iconSize?: number; rounded?: 'squircle' | 'circle' }) {
  const theme = useTheme()
  const color = theme.hue(hue)
  return (
    <View
      layout={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
      style={{ background: withAlpha(color, theme.scheme === 'dark' ? 0.16 : 0.13), cornerRadius: rounded === 'circle' ? size / 2 : size * 0.32, cornerCurve: 'continuous' }}
    >
      <Icon name={icon} size={iconSize ?? Math.round(size * 0.48)} color={color} />
    </View>
  )
}

export function Badge({ label, tone = 'accent', icon }: { label: string; tone?: 'accent' | 'positive' | 'negative' | 'warning' | 'info' | 'neutral'; icon?: IconName }) {
  const palette = usePalette()
  const colors = {
    accent: [palette.accentSoft, palette.accent],
    positive: [palette.positiveSoft, palette.positive],
    negative: [palette.negativeSoft, palette.negative],
    warning: [palette.warningSoft, palette.warning],
    info: [palette.infoSoft, palette.info],
    neutral: [palette.surfaceSunken, palette.textSecondary],
  }[tone]
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, height: 22, alignSelf: 'flex-start' }} style={{ background: colors[0], cornerRadius: 11 }}>
      {icon !== undefined && <Icon name={icon} size={12} color={colors[1]} />}
      <Txt variant="micro" color={colors[1]} lines={1}>
        {label}
      </Txt>
    </View>
  )
}

// Section scaffolding -------------------------------------------------------------------------------

export function SectionHeader({ title, action, onAction, subtitle, layout }: { title: string; action?: string; onAction?: () => void; subtitle?: string; layout?: LayoutStyleProps }) {
  return (
    <Row justify="space-between" align="flex-end" layout={{ marginBottom: space.md, ...layout }}>
      <Stack gap={2} layout={{ flex: 1 }}>
        <Txt variant="title3" lines={1}>
          {title}
        </Txt>
        {subtitle !== undefined && (
          <Txt variant="footnote" tone="secondary" lines={1}>
            {subtitle}
          </Txt>
        )}
      </Stack>
      {action !== undefined && (
        <Pressable onPress={onAction} haptic="selection" pressedOpacity={0.6} pressedScale={1} layout={{ paddingVertical: 4, paddingLeft: space.md }}>
          <Txt variant="subhead" tone="accent" lines={1}>
            {action}
          </Txt>
        </Pressable>
      )}
    </Row>
  )
}

export function EmptyState({ icon, title, message, action, onAction, compact = false }: { icon: IconName; title: string; message: string; action?: string; onAction?: () => void; compact?: boolean }) {
  const palette = usePalette()
  return (
    <View layout={{ alignItems: 'center', paddingVertical: compact ? space.xl : space.huge, paddingHorizontal: space.xxl, gap: space.md }}>
      <View layout={{ width: compact ? 48 : 64, height: compact ? 48 : 64, alignItems: 'center', justifyContent: 'center' }} style={{ background: palette.accentSoft, cornerRadius: compact ? 16 : 22, cornerCurve: 'continuous' }}>
        <Icon name={icon} size={compact ? 22 : 28} color={palette.accent} />
      </View>
      <Txt variant={compact ? 'headline' : 'title3'} align="center">
        {title}
      </Txt>
      <Txt variant="footnote" tone="secondary" align="center" layout={{ maxWidth: 300 }}>
        {message}
      </Txt>
      {action !== undefined && <Button title={action} onPress={onAction} variant="tonal" size="sm" layout={{ marginTop: space.xs }} />}
    </View>
  )
}

export function ListRow({
  icon,
  iconHue,
  title,
  subtitle,
  value,
  valueTone,
  onPress,
  trailing,
  chevron,
  destructive = false,
}: {
  icon?: IconName
  iconHue?: CategoryHue
  title: string
  subtitle?: string
  value?: string
  valueTone?: TextTone
  onPress?: () => void
  trailing?: ReactNode
  chevron?: boolean
  destructive?: boolean
}) {
  const palette = usePalette()
  const content = (
    <>
      {icon !== undefined &&
        (iconHue !== undefined ? (
          <HueIcon icon={icon} hue={iconHue} size={32} />
        ) : (
          <View layout={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }} style={{ background: destructive ? palette.negativeSoft : palette.surfaceSunken, cornerRadius: 10, cornerCurve: 'continuous' }}>
            <Icon name={icon} size={17} color={destructive ? palette.negative : palette.textSecondary} />
          </View>
        ))}
      <Stack gap={2} layout={{ flex: 1 }}>
        <Txt variant="bodyMedium" tone={destructive ? 'negative' : 'primary'} lines={1}>
          {title}
        </Txt>
        {subtitle !== undefined && (
          <Txt variant="footnote" tone="secondary" lines={2}>
            {subtitle}
          </Txt>
        )}
      </Stack>
      {value !== undefined && (
        <Txt variant="callout" tone={valueTone ?? 'secondary'} lines={1} layout={{ maxWidth: 160 }}>
          {value}
        </Txt>
      )}
      {trailing}
      {(chevron ?? (onPress !== undefined && trailing === undefined)) && <Icon name="chevron-right" size={16} color={palette.textTertiary} />}
    </>
  )
  const rowLayout: LayoutStyleProps = { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: subtitle !== undefined ? 11 : 13, minHeight: 52 }
  if (onPress === undefined) return <View layout={rowLayout}>{content}</View>
  return (
    <Pressable onPress={onPress} pressedScale={0.985} haptic="selection" layout={rowLayout}>
      {content}
    </Pressable>
  )
}

/** Groups `ListRow`s into an inset card with hairline separators between rows. */
export function Group({ children, title, footer, layout }: { children: ReactNode; title?: string; footer?: string; layout?: LayoutStyleProps }) {
  const items = (Array.isArray(children) ? children : [children]).flat().filter((child) => child !== null && child !== undefined && child !== false)
  return (
    <Stack gap={space.sm} layout={layout}>
      {title !== undefined && (
        <Txt variant="caption" tone="secondary" layout={{ marginLeft: space.lg }} lines={1}>
          {title.toUpperCase()}
        </Txt>
      )}
      <Surface padding={0} layout={{ overflow: 'hidden' }}>
        {items.map((child, index) => (
          <View key={index}>
            {index > 0 && <Divider inset={space.lg} />}
            {child as ReactNode}
          </View>
        ))}
      </Surface>
      {footer !== undefined && (
        <Txt variant="footnote" tone="tertiary" layout={{ marginHorizontal: space.lg }}>
          {footer}
        </Txt>
      )}
    </Stack>
  )
}

/** Fades and lifts a view in when it mounts. Purely decorative. */
export function FadeIn({ children, delay = 0, layout }: { children: ReactNode; delay?: number; layout?: LayoutStyleProps }) {
  return (
    <View
      layout={layout}
      style={{ opacity: 0, translateY: 8 }}
      ref={(view: ViewSpec | null) => {
        if (view === null || view.opacity > 0.5) return
        view.animate(0.38, AnimationCurve.EaseOut, () => {
          view.opacity = 1
          view.setTranslation(0, 0, 0)
        }).startAnimation(delay / 1000)
      }}
    >
      {children}
    </View>
  )
}
