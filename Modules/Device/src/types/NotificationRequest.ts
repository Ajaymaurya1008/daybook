import type { NotificationRepeat } from './NotificationRepeat'

/** A local notification to deliver at a time on this device. */
export interface NotificationRequest {
  /** Stable identifier. Scheduling the same id again replaces the pending notification. */
  id: string
  title: string
  body: string
  /** First delivery time in milliseconds since the Unix epoch. */
  fireAt: number
  /** Daily and weekly repeats keep the local time of day of `fireAt`. */
  repeats: NotificationRepeat
}
