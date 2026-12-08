import { SecureStore } from 'app-device'
import { merchantFromNarration } from '../lib/csv'
import { DAY, startOfDay } from '../domain/dates'
import type { Paise } from '../domain/money'
import { pairOwnTransfers } from '../domain/transfers'
import type { CategoryHue } from '../theme/palette'
import type { PaymentMethod } from '../domain/types'
import { notifyChanged, query, run, transaction } from './db'
import { accountBalances, createAccount, getAccount } from './entities'
import { newId } from './ids'
import { findLikelyDuplicate, insertTransactionsBatch, suggestCategoryFor, type TransactionDraft } from './transactions'

/*
 * Account Aggregator (AA) integration.
 *
 * In India, apps read bank data through RBI-licensed Account Aggregators: the user approves a
 * consent in their AA app, banks (FIPs) send encrypted data to the app (an FIU), and the user can
 * revoke the consent at any time. No bank passwords are involved.
 *
 * A live connection requires the app's publisher to be a registered FIU with an AA contract and
 * server-side keys. This build has none, so the only provider that can link accounts is the demo
 * provider below, which generates sample data locally and says so everywhere it appears.
 */

export interface DiscoveredAccount {
  /** Provider's reference for the account, used when linking. */
  ref: string
  fipName: string
  maskedNumber: string
  type: 'savings' | 'current' | 'credit_card'
}

export interface FiTransaction {
  txnId: string
  direction: 'debit' | 'credit'
  amount: Paise
  narration: string
  valueDate: number
  mode: PaymentMethod
}

export interface FiSnapshot {
  balance: Paise
  transactions: FiTransaction[]
}

export interface ConsentRequest {
  purpose: string
  dataTypes: string[]
  /** How far back transaction history is requested. */
  historyDays: number
  frequency: string
  validForDays: number
}

export interface AggregatorProvider {
  id: string
  name: string
  /** Demo providers generate data on the device. They never represent a real bank. */
  demo: boolean
  /** Whether this build can actually use the provider. */
  available: boolean
  unavailableReason?: string
  consent: ConsentRequest
  discover(): Promise<DiscoveredAccount[]>
  /** Returns an opaque consent token for the approved accounts. */
  approveConsent(accounts: DiscoveredAccount[]): Promise<{ consentId: string; token: string; expiresAt: number }>
  fetch(link: BankLink, token: string, since: number, now: number): Promise<FiSnapshot>
}

export interface BankLink {
  id: string
  providerId: string
  accountId: string
  fipName: string
  maskedNumber: string
  accountType: DiscoveredAccount['type']
  consentId: string
  consentExpiresAt: number
  status: 'active' | 'revoked' | 'expired'
  balance: Paise | null
  balanceAt: number | null
  lastSyncAt: number | null
  linkedAt: number
  isDemo: boolean
}

const standardConsent: ConsentRequest = {
  purpose: 'Personal finance management: track spending, budgets and balances',
  dataTypes: ['Account profile (name of bank, masked account number)', 'Balance', 'Transactions'],
  historyDays: 90,
  frequency: 'Only when you tap Sync',
  validForDays: 365,
}

// Demo provider ------------------------------------------------------------------------------------

function seededRandom(seed: string): () => number {
  let state = 0
  for (const char of seed) state = (Math.imul(state, 31) + char.charCodeAt(0)) | 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

const demoSavingsSpends: [string, number, number, PaymentMethod][] = [
  ['UPI/DR/{ref}/SWIGGY/YESB/swiggy@ybl/Food', 180, 650, 'upi'],
  ['UPI/DR/{ref}/ZEPTO/ICIC/zepto@icici/Groceries', 250, 1400, 'upi'],
  ['UPI/DR/{ref}/UBER INDIA/HDFC/uber@hdfcbank/Ride', 120, 480, 'upi'],
  ['POS {ref} DMART MUMBAI', 900, 3200, 'debit_card'],
  ['UPI/DR/{ref}/BESCOM/SBIN/bescom@sbi/Electricity', 1100, 2400, 'upi'],
  ['ATM WDL {ref} ANDHERI EAST', 2000, 5000, 'cash'],
]
const demoCardSpends: [string, number, number, PaymentMethod][] = [
  ['AMAZON PAY INDIA PRIVA {ref}', 400, 4200, 'credit_card'],
  ['NETFLIX.COM {ref}', 649, 649, 'credit_card'],
  ['MAKEMYTRIP INDIA PVT {ref}', 3500, 9800, 'credit_card'],
  ['STARBUCKS COFFEE {ref}', 280, 690, 'credit_card'],
]

/**
 * Generates a believable but entirely fictional history for a demo account. The same link and
 * day always produce the same transactions, so repeated syncs do not create new data.
 */
function demoHistory(link: BankLink, since: number, now: number): FiSnapshot {
  const transactions: FiTransaction[] = []
  const start = Math.max(startOfDay(since), startOfDay(now - standardConsent.historyDays * DAY))
  const card = link.accountType === 'credit_card'
  for (let day = start; day <= now; day += DAY) {
    const random = seededRandom(`${link.maskedNumber}:${day}`)
    const date = new Date(day)
    const ref = () => String(Math.floor(400000000000 + random() * 99999999999))
    if (!card && date.getDate() === 1) {
      transactions.push({ txnId: `DEMO-${link.maskedNumber}-${day}-SAL`, direction: 'credit', amount: 9250000, narration: 'NEFT CR-DEMO EMPLOYER PVT LTD-SALARY', valueDate: day + 10 * 3600_000, mode: 'bank_transfer' })
    }
    if (!card && date.getDate() === 5) {
      // Pays the demo credit card in full: a transfer between the user's own accounts.
      transactions.push({ txnId: `DEMO-${link.maskedNumber}-${day}-CC`, direction: 'debit', amount: 1850000, narration: 'CC BILL PAYMENT DEMO BANK CARD XX9021', valueDate: day + 11 * 3600_000, mode: 'bank_transfer' })
    }
    if (card && date.getDate() === 6) {
      transactions.push({ txnId: `DEMO-${link.maskedNumber}-${day}-PAY`, direction: 'credit', amount: 1850000, narration: 'PAYMENT RECEIVED - THANK YOU', valueDate: day + 9 * 3600_000, mode: 'bank_transfer' })
    }
    const pool = card ? demoCardSpends : demoSavingsSpends
    const count = random() < 0.35 ? 0 : random() < 0.75 ? 1 : 2
    for (let index = 0; index < count; index++) {
      const [narration, low, high, mode] = pool[Math.floor(random() * pool.length)]!
      const rupees = Math.round((low + random() * (high - low)) / 10) * 10
      transactions.push({
        txnId: `DEMO-${link.maskedNumber}-${day}-${index}`,
        direction: 'debit',
        amount: rupees * 100,
        narration: narration.replace('{ref}', ref()),
        valueDate: day + Math.floor((9 + random() * 12) * 3600_000),
        mode,
      })
    }
  }
  const balanceRandom = seededRandom(`${link.maskedNumber}:balance:${startOfDay(now)}`)
  const rupees = (paise: number) => Math.round(paise / 100) * 100
  const balance = card ? -rupees(800000 + balanceRandom() * 2400000) : rupees(6500000 + balanceRandom() * 9000000)
  return { balance, transactions: transactions.filter((item) => item.valueDate >= since && item.valueDate <= now) }
}

const demoProvider: AggregatorProvider = {
  id: 'demo',
  name: 'Demo Account Aggregator',
  demo: true,
  available: true,
  consent: standardConsent,
  discover: async () => [
    { ref: 'demo-savings', fipName: 'Demo Bank (sample data)', maskedNumber: 'XX7314', type: 'savings' },
    { ref: 'demo-card', fipName: 'Demo Bank (sample data)', maskedNumber: 'XX9021', type: 'credit_card' },
  ],
  approveConsent: async () => ({
    consentId: `demo-consent-${newId('c_')}`,
    token: `demo-token-${newId('k_')}${newId('k_')}`,
    expiresAt: Date.now() + standardConsent.validForDays * DAY,
  }),
  fetch: async (link, _token, since, now) => demoHistory(link, since, now),
}

/** Licensed AAs need an FIU registration and server keys that this build does not have. */
const liveProvider: AggregatorProvider = {
  id: 'aa-live',
  name: 'RBI-licensed Account Aggregators',
  demo: false,
  available: false,
  unavailableReason:
    'Connecting real banks needs Daybook’s publisher to be a registered Financial Information User with an Account Aggregator contract and server keys. This build has none, so no real bank can be connected. Import a CSV statement instead.',
  consent: standardConsent,
  discover: async () => {
    throw new Error('Live Account Aggregator access is not configured in this build.')
  },
  approveConsent: async () => {
    throw new Error('Live Account Aggregator access is not configured in this build.')
  },
  fetch: async () => {
    throw new Error('Live Account Aggregator access is not configured in this build.')
  },
}

export const providers: AggregatorProvider[] = [liveProvider, demoProvider]

export function getProvider(id: string): AggregatorProvider | undefined {
  return providers.find((provider) => provider.id === id)
}

// Storage ----------------------------------------------------------------------------------------

interface BankLinkRow {
  id: string
  provider_id: string
  account_id: string
  fip_name: string
  masked_number: string
  account_type: DiscoveredAccount['type']
  consent_id: string
  consent_expires_at: number
  status: BankLink['status']
  balance: number | null
  balance_at: number | null
  last_sync_at: number | null
  linked_at: number
  is_demo: number
}

function toLink(row: BankLinkRow): BankLink {
  return {
    id: row.id,
    providerId: row.provider_id,
    accountId: row.account_id,
    fipName: row.fip_name,
    maskedNumber: row.masked_number,
    accountType: row.account_type,
    consentId: row.consent_id,
    consentExpiresAt: row.consent_expires_at,
    status: row.status,
    balance: row.balance,
    balanceAt: row.balance_at,
    lastSyncAt: row.last_sync_at,
    linkedAt: row.linked_at,
    isDemo: row.is_demo === 1,
  }
}

const tokenKey = (consentId: string) => `aa-consent:${consentId}`

export function listBankLinks(now = Date.now()): BankLink[] {
  run("UPDATE bank_links SET status = 'expired' WHERE status = 'active' AND consent_expires_at < ?", [now])
  return query<BankLinkRow>("SELECT * FROM bank_links ORDER BY status = 'active' DESC, linked_at").map(toLink)
}

export function getBankLink(id: string): BankLink | undefined {
  const row = query<BankLinkRow>('SELECT * FROM bank_links WHERE id = ?', [id])[0]
  return row === undefined ? undefined : toLink(row)
}

const demoHues: Record<DiscoveredAccount['type'], CategoryHue> = { savings: 'teal', current: 'teal', credit_card: 'rose' }

/**
 * Links approved accounts: creates a Daybook account for each (marked as sample data for demo
 * providers), stores the consent token in the secure store and records the link.
 */
export async function linkAccounts(provider: AggregatorProvider, accounts: DiscoveredAccount[]): Promise<BankLink[]> {
  if (!provider.available) throw new Error(provider.unavailableReason ?? 'This provider is not available.')
  if (accounts.length === 0) throw new Error('Choose at least one account.')
  const consent = await provider.approveConsent(accounts)
  await SecureStore.set(tokenKey(consent.consentId), consent.token)
  const now = Date.now()
  const ids: string[] = []
  transaction(() => {
    for (const item of accounts) {
      const existing = query<{ id: string; status: BankLink['status'] }>("SELECT id, status FROM bank_links WHERE provider_id = ? AND masked_number = ? AND status <> 'revoked'", [provider.id, item.maskedNumber])[0]
      if (existing !== undefined) {
        // Renewing: the account and its history stay, only the consent changes.
        run("UPDATE bank_links SET consent_id = ?, consent_expires_at = ?, status = 'active' WHERE id = ?", [consent.consentId, consent.expiresAt, existing.id])
        ids.push(existing.id)
        continue
      }
      const label = item.type === 'credit_card' ? 'Card' : 'Savings'
      const account = createAccount({
        name: `${provider.demo ? 'Demo' : item.fipName} ${label}`,
        kind: item.type === 'credit_card' ? 'credit_card' : 'bank',
        institution: item.fipName,
        last4: item.maskedNumber.slice(-4),
        openingBalance: 0,
        hue: demoHues[item.type],
        isSample: provider.demo,
      })
      const id = newId('bl_')
      run(
        `INSERT INTO bank_links (id, provider_id, account_id, fip_name, masked_number, account_type, consent_id, consent_expires_at, status, linked_at, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
        [id, provider.id, account.id, item.fipName, item.maskedNumber, item.type, consent.consentId, consent.expiresAt, now, provider.demo ? 1 : 0],
      )
      ids.push(id)
    }
  })
  notifyChanged('accounts', 'bank_links')
  return ids.map((id) => getBankLink(id)!)
}

export interface SyncSummary {
  fetched: number
  added: number
  /** Already in Daybook from an earlier sync, a scan, an SMS or manual entry. */
  matched: number
  transfers: number
  accounts: number
}

/** Fetches new data for the given links (sharing one transfer pass) and records it. */
export async function syncBankLinks(links: BankLink[], now = Date.now()): Promise<SyncSummary> {
  const active = links.filter((link) => link.status === 'active')
  if (active.length === 0) throw new Error('No active connections to sync. Renew the consent first.')
  const fetched: { link: BankLink; item: FiTransaction }[] = []
  const reported = new Map<string, Paise>()
  for (const link of active) {
    const provider = getProvider(link.providerId)
    if (provider === undefined || !provider.available) throw new Error(`${link.fipName} can’t be synced in this build.`)
    const token = await SecureStore.get(tokenKey(link.consentId))
    if (token === undefined) throw new Error(`The consent for ${link.fipName} ${link.maskedNumber} is missing from secure storage. Disconnect and link it again.`)
    const since = link.lastSyncAt === null ? now - provider.consent.historyDays * DAY : link.lastSyncAt - 2 * DAY
    const snapshot = await provider.fetch(link, token, since, now)
    reported.set(link.accountId, snapshot.balance)
    run('UPDATE bank_links SET balance = ?, balance_at = ?, last_sync_at = ? WHERE id = ?', [snapshot.balance, now, now, link.id])
    for (const item of snapshot.transactions) fetched.push({ link, item })
  }

  // Drop anything already recorded: the same bank reference, or a likely manual/SMS duplicate.
  // A transfer records both sides' ids, separated by a space.
  const known = new Set(query<{ external_ref: string }>('SELECT external_ref FROM transactions WHERE external_ref IS NOT NULL').flatMap((row) => row.external_ref.split(' ')))
  let matched = 0
  const fresh = fetched.filter(({ link, item }) => {
    if (known.has(item.txnId)) {
      matched += 1
      return false
    }
    const type = item.direction === 'debit' ? 'expense' : 'income'
    const duplicate = findLikelyDuplicate({ amount: item.amount, type, occurredAt: item.valueDate, merchant: merchantFromNarration(item.narration), accountId: link.accountId })
    if (duplicate !== undefined && duplicate.source !== 'bank') {
      matched += 1
      return false
    }
    return true
  })

  const pairs = pairOwnTransfers(fresh.map(({ link, item }) => ({ accountId: link.accountId, direction: item.direction, amount: item.amount, at: item.valueDate })))
  const paired = new Set(pairs.flat())
  const drafts: TransactionDraft[] = []
  for (const [debitIndex, creditIndex] of pairs) {
    const debit = fresh[debitIndex]!
    const credit = fresh[creditIndex]!
    drafts.push(draft(debit.link, debit.item, { type: 'transfer', toAccountId: credit.link.accountId, note: `Between your accounts · ${credit.item.narration}`, creditTxnId: credit.item.txnId }))
  }
  fresh.forEach(({ link, item }, index) => {
    if (!paired.has(index)) drafts.push(draft(link, item))
  })
  const added = await insertTransactionsBatch(drafts)
  reconcileBalances(reported)
  notifyChanged('accounts', 'transactions', 'bank_links')
  return { fetched: fetched.length, added, matched, transfers: pairs.length, accounts: active.length }
}

/**
 * History only goes back as far as the consent allows, so a linked account's computed balance
 * would drift from the bank's. Shifting the opening balance makes Daybook show what the bank
 * reported at sync time, while every transaction stays as it is.
 */
function reconcileBalances(reported: Map<string, Paise>): void {
  const computed = accountBalances()
  transaction(() => {
    for (const [accountId, balance] of reported) {
      const difference = balance - (computed.get(accountId) ?? 0)
      if (difference !== 0) run('UPDATE accounts SET opening_balance = opening_balance + ? WHERE id = ?', [difference, accountId])
    }
  })
}

function draft(link: BankLink, item: FiTransaction, transfer?: { type: 'transfer'; toAccountId: string; note: string; creditTxnId: string }): TransactionDraft {
  const type = transfer?.type ?? (item.direction === 'debit' ? 'expense' : 'income')
  const merchant = transfer !== undefined ? '' : merchantFromNarration(item.narration)
  return {
    type,
    amount: item.amount,
    categoryId: type === 'transfer' ? null : (suggestCategoryFor({ merchant, note: item.narration, type, source: 'bank' })?.categoryId ?? null),
    accountId: link.accountId,
    toAccountId: transfer?.toAccountId ?? null,
    occurredAt: item.valueDate,
    merchant,
    note: transfer?.note ?? item.narration,
    tags: link.isDemo ? ['demo-bank'] : [],
    paymentMethod: item.mode,
    source: 'bank',
    status: 'confirmed',
    reimbursable: false,
    receiptPath: null,
    externalRef: transfer === undefined ? item.txnId : `${item.txnId} ${transfer.creditTxnId}`,
    isSample: link.isDemo,
  }
}

/**
 * Revokes the consent: deletes the token so no more data can be fetched, and marks the link.
 * Imported transactions stay unless `deleteImported` is set.
 */
export async function revokeBankLink(link: BankLink, deleteImported: boolean): Promise<number> {
  const others = query<{ count: number }>("SELECT COUNT(*) AS count FROM bank_links WHERE consent_id = ? AND id <> ? AND status = 'active'", [link.consentId, link.id])[0]?.count ?? 0
  if (others === 0) await SecureStore.remove(tokenKey(link.consentId))
  let removed = 0
  transaction(() => {
    run("UPDATE bank_links SET status = 'revoked' WHERE id = ?", [link.id])
    if (deleteImported) {
      // A transfer to or from another account also moved that account's money, so its side is
      // kept as a plain expense or income there, and that account's balance stays right.
      run(
        `UPDATE transactions SET type = 'expense', to_account_id = NULL, note = 'Paid to a disconnected account · ' || note
         WHERE source = 'bank' AND type = 'transfer' AND to_account_id = ? AND account_id <> ?`,
        [link.accountId, link.accountId],
      )
      run(
        `UPDATE transactions SET type = 'income', account_id = to_account_id, to_account_id = NULL, note = 'From a disconnected account · ' || note
         WHERE source = 'bank' AND type = 'transfer' AND account_id = ? AND to_account_id IS NOT NULL AND to_account_id <> ?`,
        [link.accountId, link.accountId],
      )
      removed = run("DELETE FROM transactions WHERE source = 'bank' AND account_id = ?", [link.accountId]).changes
    }
    // A demo account with nothing left in it has no reason to stay.
    if (link.isDemo && deleteImported && getAccount(link.accountId) !== undefined) {
      const remaining = query<{ count: number }>('SELECT COUNT(*) AS count FROM transactions WHERE account_id = ? OR to_account_id = ?', [link.accountId, link.accountId])[0]?.count ?? 0
      if (remaining === 0) run('DELETE FROM accounts WHERE id = ?', [link.accountId])
    }
  })
  notifyChanged('accounts', 'transactions', 'bank_links')
  return removed
}

/**
 * Deletes stored consent tokens and their links. `demo` limits it to demo connections (cleared
 * together with sample data); `all` is used when every piece of data is erased.
 */
export async function forgetConsents(scope: 'demo' | 'all'): Promise<void> {
  const where = scope === 'demo' ? 'WHERE is_demo = 1' : ''
  const consents = query<{ consent_id: string }>(`SELECT DISTINCT consent_id FROM bank_links ${where}`)
  for (const row of consents) await SecureStore.remove(tokenKey(row.consent_id))
  run(`DELETE FROM bank_links ${where}`)
  notifyChanged('bank_links')
}

/** Consent ids currently stored, for callers that delete accounts in bulk (and with them, links). */
export function storedConsentIds(): string[] {
  return query<{ consent_id: string }>('SELECT DISTINCT consent_id FROM bank_links').map((row) => row.consent_id)
}

/** Deletes the given consents' tokens from the secure store. */
export async function removeConsentTokens(consentIds: string[]): Promise<void> {
  for (const id of consentIds) await SecureStore.remove(tokenKey(id))
  notifyChanged('bank_links')
}

/** How many imported transactions disconnecting with "delete imported" would remove. */
export function importedTransactionCount(link: BankLink): number {
  return (
    query<{ count: number }>(
      "SELECT COUNT(*) AS count FROM transactions WHERE source = 'bank' AND account_id = ? AND NOT (type = 'transfer' AND to_account_id IS NOT NULL AND to_account_id <> account_id)",
      [link.accountId],
    )[0]?.count ?? 0
  )
}
