import type { ViewProps } from 'nitro-ui-renderer'

/** Flexbox layout props accepted by every NitroUI view. */
export type LayoutStyleProps = NonNullable<ViewProps['layout']>
/** Gesture recognizers accepted by every NitroUI view. */
export type GestureRecognizer = NonNullable<ViewProps['gestureRecognizers']>[number]
