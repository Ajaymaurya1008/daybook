import { useNavigation as useNativeNavigation, useRoute as useNativeRoute } from 'nitro-ui-navigation'
import type { DateRange } from '../domain/dates'
import type { PaymentMethod, TransactionType } from '../domain/types'
import type { TransactionFilter } from '../data/transactions'

/** Values an entry screen can start from: voice, OCR, SMS, the assistant or a duplicate. */
export interface TransactionPrefill {
  type?: TransactionType
  amount?: number
  merchant?: string
  note?: string
  categoryId?: string
  accountId?: string
  occurredAt?: number
  receiptPath?: string
  source?: 'manual' | 'ocr' | 'voice' | 'sms' | 'assistant'
  paymentMethod?: PaymentMethod
  /** Invoice number, UPI reference or similar, kept for duplicate detection. */
  externalRef?: string
  tags?: string[]
}

export type RootParamList = {
  /** Open a tab from a stacked screen: `navigate('Tabs', { screen: 'Assistant', params })`. */
  Tabs: { [Tab in keyof TabParamList]: { screen: Tab; params?: TabParamList[Tab] } }[keyof TabParamList] | undefined
  AddTransaction: { id?: string; prefill?: TransactionPrefill } | undefined
  TransactionDetail: { id: string }
  Filters: { filter: TransactionFilter }
  CategoryDetail: { categoryId: string; range: DateRange; title?: string }
  MerchantDetail: { merchantKey: string; merchant: string }
  Budgets: undefined
  BudgetEdit: { id?: string; categoryId?: string } | undefined
  Goals: undefined
  GoalEdit: { id?: string } | undefined
  GoalDetail: { id: string }
  Recurring: undefined
  RecurringEdit: { id?: string } | undefined
  Accounts: undefined
  AccountEdit: { id?: string } | undefined
  Categories: undefined
  CategoryEdit: { id?: string; kind?: 'expense' | 'income' } | undefined
  Rules: undefined
  Review: undefined
  Scan: undefined
  Voice: undefined
  SmsInbox: undefined
  SmsPaste: undefined
  BankLink: undefined
  BankConsent: { providerId: string }
  ImportData: undefined
  ExportData: undefined
  Backup: undefined
  Notifications: undefined
  Privacy: undefined
  Appearance: undefined
  Benchmarks: undefined
  About: undefined
}

export type TabParamList = {
  Home: undefined
  Transactions: { filter?: TransactionFilter } | undefined
  Insights: undefined
  Assistant: { prompt?: string } | undefined
  Settings: undefined
}

export type AllParamList = RootParamList & TabParamList

type Navigate = <Name extends keyof AllParamList>(...args: undefined extends AllParamList[Name] ? [name: Name, params?: AllParamList[Name]] : [name: Name, params: AllParamList[Name]]) => void

export interface AppNavigation {
  navigate: Navigate
  goBack: () => void
  canGoBack: () => boolean
  setOptions: (options: Record<string, unknown>) => void
  getParent?: () => AppNavigation | undefined
}

/** Typed navigation for every screen in the app. */
export function useAppNavigation(): AppNavigation {
  return useNativeNavigation() as unknown as AppNavigation
}

export function useParams<Name extends keyof AllParamList>(_name: Name): AllParamList[Name] {
  return (useNativeRoute().params ?? undefined) as AllParamList[Name]
}
