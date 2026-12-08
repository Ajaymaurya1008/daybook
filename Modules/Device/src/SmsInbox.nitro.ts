import { Android, iOS, type HybridObject } from 'nitro-core'
import type { PermissionState } from './types/PermissionState'
import type { SmsMessage } from './types/SmsMessage'

export * from '#nitro/SmsInbox'

/**
 * Read-only access to the Android SMS inbox with the READ_SMS permission. iOS gives apps no
 * access to messages, so `isSupported` is false there and every request rejects.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridSmsInbox' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridSmsInbox' } })
export declare class SmsInbox extends HybridObject {
  static readonly isSupported: boolean
  static permissionState(): Promise<PermissionState>
  /** Shows the system prompt. Resolves `true` when READ_SMS is granted. */
  static requestPermission(): Promise<boolean>
  /** Inbox messages received after `since` (epoch ms), newest first, at most `limit`. */
  static read(since: number, limit: number): Promise<SmsMessage[]>
}
