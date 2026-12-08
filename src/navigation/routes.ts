import type { ComponentType } from 'react'
import { AccountEditScreen, AccountsScreen } from '../screens/AccountsScreens'
import { AddTransactionScreen } from '../screens/AddTransactionScreen'
import { BankConsentScreen, BankLinkScreen } from '../screens/BankScreens'
import { BudgetEditScreen } from '../screens/BudgetEditScreen'
import { BudgetsScreen } from '../screens/BudgetsScreen'
import { CategoriesScreen, CategoryEditScreen, RulesScreen } from '../screens/CategoriesScreens'
import { ScanScreen, SmsInboxScreen, SmsPasteScreen, VoiceScreen } from '../screens/CaptureScreens'
import { BackupScreen, ExportDataScreen, ImportDataScreen } from '../screens/DataScreens'
import { GoalDetailScreen } from '../screens/GoalDetailScreen'
import { GoalEditScreen } from '../screens/GoalEditScreen'
import { GoalsScreen } from '../screens/GoalsScreen'
import { RecurringEditScreen } from '../screens/RecurringEditScreen'
import { RecurringScreen } from '../screens/RecurringScreen'
import { CategoryDetailScreen } from '../screens/CategoryDetailScreen'
import { FiltersScreen } from '../screens/FiltersScreen'
import { MerchantDetailScreen } from '../screens/MerchantDetailScreen'
import { AboutScreen, AppearanceScreen, BenchmarksScreen, NotificationsScreen, PrivacyScreen } from '../screens/PreferenceScreens'
import { ReviewScreen } from '../screens/ReviewScreen'
import { TransactionDetailScreen } from '../screens/TransactionDetailScreen'
import type { RootParamList } from './types'

export interface RouteDefinition {
  name: Exclude<keyof RootParamList, 'Tabs'>
  component: ComponentType<never>
  title: string
  /** Presented as a sheet instead of pushed. */
  modal?: boolean
  detents?: number[]
}

/** Every screen pushed or presented over the tabs. */
export const routes: RouteDefinition[] = [
  { name: 'AddTransaction', component: AddTransactionScreen, title: 'New transaction', modal: true },
  { name: 'TransactionDetail', component: TransactionDetailScreen, title: 'Transaction' },
  { name: 'Filters', component: FiltersScreen, title: 'Filters', modal: true },
  { name: 'Review', component: ReviewScreen, title: 'Review' },
  { name: 'CategoryDetail', component: CategoryDetailScreen, title: 'Category' },
  { name: 'MerchantDetail', component: MerchantDetailScreen, title: 'Merchant' },
  { name: 'Budgets', component: BudgetsScreen, title: 'Budgets' },
  { name: 'BudgetEdit', component: BudgetEditScreen, title: 'Budget', modal: true },
  { name: 'Goals', component: GoalsScreen, title: 'Goals' },
  { name: 'GoalDetail', component: GoalDetailScreen, title: 'Goal' },
  { name: 'GoalEdit', component: GoalEditScreen, title: 'Goal', modal: true },
  { name: 'Recurring', component: RecurringScreen, title: 'Bills & subscriptions' },
  { name: 'RecurringEdit', component: RecurringEditScreen, title: 'Recurring', modal: true },
  { name: 'Accounts', component: AccountsScreen, title: 'Accounts' },
  { name: 'AccountEdit', component: AccountEditScreen, title: 'Account', modal: true },
  { name: 'Categories', component: CategoriesScreen, title: 'Categories' },
  { name: 'CategoryEdit', component: CategoryEditScreen, title: 'Category', modal: true },
  { name: 'Rules', component: RulesScreen, title: 'Learned rules' },
  { name: 'ExportData', component: ExportDataScreen, title: 'Export' },
  { name: 'ImportData', component: ImportDataScreen, title: 'Import' },
  { name: 'Backup', component: BackupScreen, title: 'Backup & restore' },
  { name: 'Scan', component: ScanScreen, title: 'Scan a bill' },
  { name: 'Voice', component: VoiceScreen, title: 'Voice entry' },
  { name: 'SmsInbox', component: SmsInboxScreen, title: 'SMS detection' },
  { name: 'SmsPaste', component: SmsPasteScreen, title: 'Read a bank SMS' },
  { name: 'BankLink', component: BankLinkScreen, title: 'Bank connections' },
  { name: 'BankConsent', component: BankConsentScreen, title: 'Consent', modal: true },
  { name: 'Appearance', component: AppearanceScreen, title: 'Appearance' },
  { name: 'Notifications', component: NotificationsScreen, title: 'Notifications' },
  { name: 'Privacy', component: PrivacyScreen, title: 'Privacy & security' },
  { name: 'Benchmarks', component: BenchmarksScreen, title: 'Performance' },
  { name: 'About', component: AboutScreen, title: 'About' },
]
