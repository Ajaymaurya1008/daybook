import type { CategoryHue } from '../theme/palette'
import type { IconName } from '../ui/icons'
import type { Paise } from './money'

export type TransactionType = 'expense' | 'income' | 'transfer'

export type PaymentMethod = 'upi' | 'credit_card' | 'debit_card' | 'bank_transfer' | 'cash' | 'wallet' | 'other'

/** Where a transaction came from. Shown to the user so automated entries are never mistaken for typed ones. */
export type TransactionSource = 'manual' | 'sms' | 'notification' | 'ocr' | 'voice' | 'import' | 'bank' | 'assistant' | 'sample'

/** `pending` entries were detected automatically and wait for the user's confirmation. */
export type TransactionStatus = 'confirmed' | 'pending'

export interface Transaction {
  id: string
  type: TransactionType
  /** Always positive. The type decides the direction. */
  amount: Paise
  currency: string
  categoryId: string | null
  accountId: string
  /** Destination account for transfers between the user's own accounts. */
  toAccountId: string | null
  occurredAt: number
  merchant: string
  note: string
  tags: string[]
  paymentMethod: PaymentMethod
  source: TransactionSource
  status: TransactionStatus
  reimbursable: boolean
  /** Path of an attached bill or receipt image, inside the app sandbox. */
  receiptPath: string | null
  /** A stable external identifier, such as a UPI reference, used for duplicate detection. */
  externalRef: string | null
  isSample: boolean
  createdAt: number
  updatedAt: number
}

export interface TransactionSplit {
  id: string
  transactionId: string
  categoryId: string
  amount: Paise
  note: string
}

export type AccountKind = 'bank' | 'credit_card' | 'wallet' | 'cash'

export interface Account {
  id: string
  name: string
  kind: AccountKind
  institution: string
  last4: string
  openingBalance: Paise
  hue: CategoryHue
  isSample: boolean
  archived: boolean
  createdAt: number
}

export type CategoryKind = 'expense' | 'income'

export interface Category {
  id: string
  name: string
  icon: IconName
  hue: CategoryHue
  kind: CategoryKind
  sortOrder: number
  isSystem: boolean
}

export type BudgetPeriod = 'monthly' | 'weekly' | 'custom'

export interface Budget {
  id: string
  name: string
  /** `null` is the overall budget across every expense category. */
  categoryId: string | null
  amount: Paise
  period: BudgetPeriod
  /** For custom periods: the inclusive window. Ignored for monthly and weekly budgets. */
  startDate: number | null
  endDate: number | null
  /** Fraction of the budget at which to warn, such as 0.8. */
  alertAt: number
  isSample: boolean
  createdAt: number
}

export interface Goal {
  id: string
  name: string
  icon: IconName
  hue: CategoryHue
  targetAmount: Paise
  targetDate: number | null
  isSample: boolean
  createdAt: number
}

export interface GoalContribution {
  id: string
  goalId: string
  amount: Paise
  occurredAt: number
  note: string
}

export type Cadence = 'weekly' | 'monthly' | 'quarterly' | 'yearly'

/** `suggested` items were inferred from history and need the user to confirm them. */
export type RecurringStatus = 'active' | 'paused' | 'suggested' | 'dismissed'

export interface RecurringPayment {
  id: string
  name: string
  merchant: string
  amount: Paise
  categoryId: string | null
  accountId: string | null
  cadence: Cadence
  nextDue: number
  isSubscription: boolean
  status: RecurringStatus
  remindDaysBefore: number
  isSample: boolean
  createdAt: number
}

export const paymentMethodLabels: Record<PaymentMethod, string> = {
  upi: 'UPI',
  credit_card: 'Credit card',
  debit_card: 'Debit card',
  bank_transfer: 'Bank transfer',
  cash: 'Cash',
  wallet: 'Wallet',
  other: 'Other',
}

export const paymentMethodIcons: Record<PaymentMethod, IconName> = {
  upi: 'smartphone',
  credit_card: 'credit-card',
  debit_card: 'credit-card',
  bank_transfer: 'landmark',
  cash: 'banknote',
  wallet: 'wallet',
  other: 'circle-dashed',
}

export const sourceLabels: Record<TransactionSource, string> = {
  manual: 'Added manually',
  sms: 'Detected from SMS',
  notification: 'Detected from notification',
  ocr: 'Scanned bill',
  voice: 'Voice entry',
  import: 'Imported',
  bank: 'Bank sync',
  assistant: 'Added by assistant',
  sample: 'Sample data',
}

export const accountKindLabels: Record<AccountKind, string> = {
  bank: 'Bank account',
  credit_card: 'Credit card',
  wallet: 'Wallet',
  cash: 'Cash',
}

export const accountKindIcons: Record<AccountKind, IconName> = {
  bank: 'landmark',
  credit_card: 'credit-card',
  wallet: 'wallet',
  cash: 'banknote',
}

export const cadenceLabels: Record<Cadence, string> = {
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
}

/** Converts a recurring amount into its monthly equivalent. */
export function monthlyEquivalent(amount: Paise, cadence: Cadence): Paise {
  switch (cadence) {
    case 'weekly':
      return Math.round((amount * 52) / 12)
    case 'monthly':
      return amount
    case 'quarterly':
      return Math.round(amount / 3)
    case 'yearly':
      return Math.round(amount / 12)
  }
}
