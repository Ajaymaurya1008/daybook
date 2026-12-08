import { Android, iOS, type HybridObject } from 'nitro-core'
import type { NotificationRequest } from './types/NotificationRequest'
import type { PermissionState } from './types/PermissionState'

export * from '#nitro/LocalNotifications'

/**
 * Schedules notifications on the device, with no server. iOS uses UNUserNotificationCenter.
 * Android uses AlarmManager with a broadcast receiver that posts the notification, and re-arms
 * pending notifications after a reboot.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridLocalNotifications' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridLocalNotifications' } })
export declare class LocalNotifications extends HybridObject {
  static permissionState(): Promise<PermissionState>
  /** Shows the system prompt when needed. Resolves `true` when notifications are allowed. */
  static requestPermission(): Promise<boolean>
  /** Schedules or replaces a notification with the request's id. */
  static schedule(request: NotificationRequest): Promise<void>
  /** Cancels pending notifications whose id starts with the prefix. Resolves once they are removed. */
  static cancel(idPrefix: string): Promise<void>
  /** Identifiers of notifications still waiting to be delivered. */
  static pendingIds(): Promise<string[]>
}
