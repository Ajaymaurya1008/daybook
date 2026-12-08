import type { Category } from './types'

/** Built-in categories. IDs are stable because imports, rules and budgets reference them. */
export const defaultCategories: Category[] = [
  { id: 'food', name: 'Food & dining', icon: 'utensils', hue: 'coral', kind: 'expense', sortOrder: 0, isSystem: true },
  { id: 'groceries', name: 'Groceries', icon: 'shopping-basket', hue: 'lime', kind: 'expense', sortOrder: 1, isSystem: true },
  { id: 'transport', name: 'Transport', icon: 'car', hue: 'sky', kind: 'expense', sortOrder: 2, isSystem: true },
  { id: 'fuel', name: 'Fuel', icon: 'fuel', hue: 'orange', kind: 'expense', sortOrder: 3, isSystem: true },
  { id: 'shopping', name: 'Shopping', icon: 'shopping-bag', hue: 'rose', kind: 'expense', sortOrder: 4, isSystem: true },
  { id: 'bills', name: 'Bills & utilities', icon: 'zap', hue: 'amber', kind: 'expense', sortOrder: 5, isSystem: true },
  { id: 'rent', name: 'Rent', icon: 'house', hue: 'iris', kind: 'expense', sortOrder: 6, isSystem: true },
  { id: 'entertainment', name: 'Entertainment', icon: 'clapperboard', hue: 'violet', kind: 'expense', sortOrder: 7, isSystem: true },
  { id: 'subscriptions', name: 'Subscriptions', icon: 'repeat', hue: 'teal', kind: 'expense', sortOrder: 8, isSystem: true },
  { id: 'health', name: 'Health', icon: 'heart-pulse', hue: 'mint', kind: 'expense', sortOrder: 9, isSystem: true },
  { id: 'travel', name: 'Travel', icon: 'plane', hue: 'sky', kind: 'expense', sortOrder: 10, isSystem: true },
  { id: 'education', name: 'Education', icon: 'graduation-cap', hue: 'gold', kind: 'expense', sortOrder: 11, isSystem: true },
  { id: 'personal_care', name: 'Personal care', icon: 'sparkles', hue: 'rose', kind: 'expense', sortOrder: 12, isSystem: true },
  { id: 'fitness', name: 'Fitness', icon: 'dumbbell', hue: 'lime', kind: 'expense', sortOrder: 13, isSystem: true },
  { id: 'gifts', name: 'Gifts & donations', icon: 'gift', hue: 'coral', kind: 'expense', sortOrder: 14, isSystem: true },
  { id: 'family', name: 'Family', icon: 'baby', hue: 'amber', kind: 'expense', sortOrder: 15, isSystem: true },
  { id: 'emi', name: 'Loans & EMI', icon: 'landmark', hue: 'slate', kind: 'expense', sortOrder: 16, isSystem: true },
  { id: 'insurance', name: 'Insurance', icon: 'shield-check', hue: 'teal', kind: 'expense', sortOrder: 17, isSystem: true },
  { id: 'investments', name: 'Investments', icon: 'trending-up', hue: 'mint', kind: 'expense', sortOrder: 18, isSystem: true },
  { id: 'home', name: 'Home & services', icon: 'wrench', hue: 'orange', kind: 'expense', sortOrder: 19, isSystem: true },
  { id: 'cash_withdrawal', name: 'Cash withdrawal', icon: 'banknote', hue: 'slate', kind: 'expense', sortOrder: 20, isSystem: true },
  { id: 'other_expense', name: 'Other', icon: 'circle-dashed', hue: 'slate', kind: 'expense', sortOrder: 21, isSystem: true },
  { id: 'salary', name: 'Salary', icon: 'briefcase', hue: 'mint', kind: 'income', sortOrder: 100, isSystem: true },
  { id: 'freelance', name: 'Freelance', icon: 'laptop', hue: 'iris', kind: 'income', sortOrder: 101, isSystem: true },
  { id: 'interest', name: 'Interest & dividends', icon: 'percent', hue: 'gold', kind: 'income', sortOrder: 102, isSystem: true },
  { id: 'refund', name: 'Refunds & cashback', icon: 'rotate-ccw', hue: 'sky', kind: 'income', sortOrder: 103, isSystem: true },
  { id: 'gift_received', name: 'Money received', icon: 'hand-coins', hue: 'coral', kind: 'income', sortOrder: 104, isSystem: true },
  { id: 'other_income', name: 'Other income', icon: 'circle-dashed', hue: 'slate', kind: 'income', sortOrder: 105, isSystem: true },
]

/** Categories excluded from "discretionary" spending in insights and savings suggestions. */
export const essentialCategoryIds = new Set(['rent', 'bills', 'groceries', 'emi', 'insurance', 'health', 'education', 'fuel', 'transport'])

/** Spending that moves money into savings rather than consuming it. */
export const savingsCategoryIds = new Set(['investments'])
