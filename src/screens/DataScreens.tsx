import { useMemo, useState } from 'react'
import { View } from 'nitro-ui-renderer'
import { DetailScreen } from '../components/Screen'
import { createBackup, restoreBackup, type BackupFile } from '../data/backup'
import { restoreAttachments, withAttachments } from '../services/backupAttachments'
import { removeConsentTokens, storedConsentIds } from '../data/bank'
import { exportData, formatInfo, type ExportFormat } from '../data/exporters'
import { backupSummary, commitImport, identifyImport, mergeBackup, planDaybookImport, planStatementImport, type ImportPlan, type ImportSummary } from '../data/importers'
import { listAccounts } from '../data/entities'
import { setPref, usePref } from '../data/prefs'
import { summarize } from '../data/transactions'
import { isoDate, longDate, resolveRange, shortDate, type RangePreset } from '../domain/dates'
import { formatMoney } from '../domain/money'
import { useAppNavigation } from '../navigation/types'
import { documentsPath, fileName, pickDocument, readTextFile, shareFile, writeFile, exportsDirectory } from '../platform/files'
import { haptic } from '../platform/haptics'
import { space } from '../theme'
import { Badge, Button, Checkbox, Chip, Group, ListRow, ProgressBar, Row, Stack, Surface, Switch, Txt } from '../ui/primitives'
import { Pressable } from '../ui/Pressable'
import { Sheet } from '../ui/Sheet'
import { showToast, ToastHost } from '../ui/Toast'
import type { IconName } from '../ui/icons'

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

const formatIcons: Record<ExportFormat, IconName> = { csv: 'file-text', xlsx: 'layers', json: 'database', pdf: 'receipt' }
const exportRanges: { value: RangePreset | 'all'; label: string }[] = [
  { value: 'all', label: 'All time' },
  { value: 'thisMonth', label: 'This month' },
  { value: 'lastMonth', label: 'Last month' },
  { value: 'last3Months', label: '3 months' },
  { value: 'last6Months', label: '6 months' },
  { value: 'thisYear', label: 'This year' },
]

// ---------------------------------------------------------------------------------------------
// Export

export function ExportDataScreen() {
  const [format, setFormat] = useState<ExportFormat>('csv')
  const [preset, setPreset] = useState<RangePreset | 'all'>('all')
  const [accountId, setAccountId] = useState<string | undefined>(undefined)
  const [includePending, setIncludePending] = useState(false)
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState<{ name: string; bytes: number; count: number; path: string; mimeType: string } | undefined>(undefined)
  const accounts = useMemo(() => listAccounts(), [])
  const range = preset === 'all' ? undefined : resolveRange(preset)
  const count = useMemo(
    () => summarize({ from: range?.start, to: range?.end, accountIds: accountId === undefined ? undefined : [accountId], status: includePending ? undefined : 'confirmed' }).count,
    [range?.start, range?.end, accountId, includePending],
  )
  const json = format === 'json'

  const run = async () => {
    setBusy(true)
    try {
      const result = await exportData({ format, range, accountId, includePending })
      setLast({ name: result.fileName, bytes: result.bytes, count: result.count, path: result.path, mimeType: result.mimeType })
      haptic.success()
      await shareFile(result.path, result.mimeType, result.fileName)
    } catch (error) {
      haptic.error()
      showToast({ message: `Export failed: ${errorMessage(error)}`, icon: 'triangle-alert', tone: 'negative' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <View layout={{ flex: 1 }}>
      <DetailScreen>
        <Group title="Format">
          {(Object.keys(formatInfo) as ExportFormat[]).map((key) => (
            <ListRow
              key={key}
              icon={formatIcons[key]}
              title={formatInfo[key].label}
              subtitle={formatInfo[key].description}
              trailing={<Checkbox checked={format === key} />}
              onPress={() => {
                setFormat(key)
                haptic.selection()
              }}
            />
          ))}
        </Group>

        {!json && (
          <Stack gap={space.md}>
            <Txt variant="footnote" tone="secondary" weight="semibold">
              DATES
            </Txt>
            <Row gap={space.xs} layout={{ flexWrap: 'wrap' }}>
              {exportRanges.map((item) => (
                <Chip key={item.value} label={item.label} selected={preset === item.value} onPress={() => setPreset(item.value)} />
              ))}
            </Row>
            <Txt variant="footnote" tone="secondary" weight="semibold" layout={{ marginTop: space.sm }}>
              ACCOUNT
            </Txt>
            <Row gap={space.xs} layout={{ flexWrap: 'wrap' }}>
              <Chip label="All accounts" selected={accountId === undefined} onPress={() => setAccountId(undefined)} />
              {accounts.map((account) => (
                <Chip key={account.id} label={account.name} selected={accountId === account.id} onPress={() => setAccountId(account.id)} />
              ))}
            </Row>
            <Surface padding={0}>
              <ListRow icon="list-checks" title="Include unconfirmed detections" subtitle="SMS or statement entries still waiting for review" trailing={<Switch value={includePending} onChange={setIncludePending} />} />
            </Surface>
          </Stack>
        )}

        <Surface tone="sunken">
          <Stack gap={space.xs}>
            <Txt variant="headline">{json ? 'Everything in Daybook' : `${count} transaction${count === 1 ? '' : 's'}`}</Txt>
            <Txt variant="footnote" tone="secondary">
              {json
                ? 'Accounts, categories, transactions, splits, budgets, goals, bills and learned rules. Use it with Backup & restore.'
                : `${range === undefined ? 'All dates' : `${longDate(range.start)} – ${longDate(range.end)}`} · ${accountId === undefined ? 'all accounts' : (accounts.find((account) => account.id === accountId)?.name ?? '')}`}
            </Txt>
          </Stack>
        </Surface>

        <Button title={busy ? 'Preparing…' : `Export ${formatInfo[format].label}`} icon="file-down" loading={busy} disabled={busy || (!json && count === 0)} onPress={() => void run()} />

        {last !== undefined && (
          <Surface>
            <Row gap={space.md}>
              <Stack gap={2} layout={{ flex: 1 }}>
                <Txt variant="subhead" weight="semibold" lines={1}>
                  {last.name}
                </Txt>
                <Txt variant="footnote" tone="secondary">{`${formatBytes(last.bytes)} · ${last.count} records`}</Txt>
              </Stack>
              <Button title="Share again" size="sm" variant="secondary" onPress={() => void shareFile(last.path, last.mimeType, last.name)} />
            </Row>
          </Surface>
        )}

        <Txt variant="caption" tone="tertiary">
          Files are created on this device and leave it only through the share sheet, to wherever you choose. No account or subscription is needed. Bill images stay on the device: they are left out of CSV, Excel and PDF exports, and can be included in a backup.
        </Txt>
      </DetailScreen>
      <ToastHost bottomOffset={40} />
    </View>
  )
}

// ---------------------------------------------------------------------------------------------
// Restore (shared by Import and Backup)

function RestoreCard({ backup, onDone }: { backup: BackupFile; onDone: (message: string) => void }) {
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const merge = async () => {
    setBusy(true)
    try {
      const { total, added } = mergeBackup(backup)
      const images = await restoreAttachments(backup)
      haptic.success()
      const imageNote = images > 0 ? ` ${images} bill ${images === 1 ? 'image' : 'images'} restored.` : ''
      onDone(total === 0 && images === 0 ? 'Nothing new: every record in the backup is already here.' : `Added ${total} records (${added.transactions ?? 0} transactions). Existing records were not changed.${imageNote}`)
    } catch (error) {
      onDone(`Nothing was changed: ${errorMessage(error)}`)
    } finally {
      setBusy(false)
    }
  }
  const replace = async () => {
    setBusy(true)
    try {
      // Keep a copy of the current data first, so a mistaken replace can be undone.
      const safety = documentsPath('backups', `Daybook-before-restore-${isoDate(Date.now())}-${Date.now()}.json`)
      await writeFile(safety, JSON.stringify(createBackup()))
      // Replacing accounts removes their bank links, so their consent keys go too.
      const consents = storedConsentIds()
      const restored = restoreBackup(backup)
      await removeConsentTokens(consents)
      const images = await restoreAttachments(backup)
      haptic.success()
      const imageNote = images > 0 ? ` and ${images} bill ${images === 1 ? 'image' : 'images'}` : ''
      onDone(`Restored ${restored} transactions${imageNote}. Your previous data was saved first as ${fileName(safety)}.`)
    } catch (error) {
      onDone(`Nothing was changed: ${errorMessage(error)}`)
    } finally {
      setBusy(false)
      setConfirm(false)
    }
  }
  return (
    <Surface>
      <Stack gap={space.md}>
        <Row gap={space.sm}>
          <Badge label="Daybook backup" icon="database" />
          <Badge label={`Schema v${backup.schemaVersion}`} tone="neutral" />
        </Row>
        <Txt variant="callout">{backupSummary(backup)}</Txt>
        <Button title="Add missing records" icon="plus" loading={busy} onPress={() => void merge()} />
        <Txt variant="caption" tone="tertiary">
          Adds anything in the backup that is not already here, matched by ID. Nothing existing is changed or deleted.
        </Txt>
        <Button title={confirm ? 'Tap again to replace everything' : 'Replace all data with this backup'} variant="destructive" disabled={busy} onPress={() => (confirm ? void replace() : (setConfirm(true), haptic.warning()))} />
        <Txt variant="caption" tone="tertiary">
          Replaces every record with the backup. A copy of your current data is saved on this device first.
        </Txt>
      </Stack>
    </Surface>
  )
}

// ---------------------------------------------------------------------------------------------
// Import

const sampleStatement = [
  'HDFC BANK Ltd.,,,,,,',
  'Statement of account,,,,,,',
  'Account No :,XXXXXXXX4821,,,,,',
  'Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance',
]

/** A short, clearly labelled example statement in the column layout Indian banks use. */
function buildSampleStatement(now: number): string {
  const day = (offset: number) => {
    const date = new Date(now - offset * 86400000)
    return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getFullYear()).slice(2)}`
  }
  const rows = [
    [day(9), 'UPI-SWIGGY-SWIGGY@ICICI-ICIC0DC0099-512345678901-FOOD ORDER', '0000512345678901', day(9), '486.00', '', '84,514.00'],
    [day(8), 'POS 4321XXXXXXXX1234 DMART AVENUE SUPERM', '0000000000001234', day(8), '2,314.50', '', '82,199.50'],
    [day(7), 'NEFT CR-HDFC0000001-ACME TECHNOLOGIES PVT LTD-SALARY DEC', 'N343260012345678', day(7), '', '1,12,000.00', '1,94,199.50'],
    [day(6), 'UPI-UBER INDIA-UBERINDIA@AXISBANK-UTIB0000100-512398765432-RIDE', '0000512398765432', day(6), '312.00', '', '1,93,887.50'],
    [day(5), 'ACH D- BAJAJ FINANCE LTD-P400ECXXXX123', '0000000000098765', day(5), '8,450.00', '', '1,85,437.50'],
    [day(4), 'UPI-NETFLIX-NETFLIX@HDFCBANK-HDFC0000001-512311112222-SUBSCRIPTION', '0000512311112222', day(4), '649.00', '', '1,84,788.50'],
    [day(3), 'IMPS-512377778888-RAHUL SHARMA-SBIN0001234-DINNER SPLIT', '0000512377778888', day(3), '', '1,250.00', '1,86,038.50'],
    [day(2), 'UPI-BESCOM-BESCOM@YBL-YESB0YBLUPI-512355556666-ELECTRICITY', '0000512355556666', day(2), '1,842.00', '', '1,84,196.50'],
    [day(1), 'ATW-4321XXXXXXXX1234-HDFC ATM KORAMANGALA', '0000000000004455', day(1), '5,000.00', '', '1,79,196.50'],
  ]
  return [...sampleStatement, ...rows.map((row) => row.map((cell) => (cell.includes(',') ? `"${cell}"` : cell)).join(','))].join('\n')
}

type ImportState =
  | { step: 'choose' }
  | { step: 'backup'; backup: BackupFile; name: string }
  | { step: 'preview'; plan: ImportPlan; name: string; rows: string[][]; statement?: { headerRow: number; columns: Parameters<typeof planStatementImport>[2] } }
  | { step: 'importing'; done: number; total: number }
  | { step: 'done'; summary: ImportSummary; name: string }

export function ImportDataScreen() {
  const navigation = useAppNavigation()
  const accounts = useMemo(() => listAccounts(), [])
  const [state, setState] = useState<ImportState>({ step: 'choose' })
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '')
  const [error, setError] = useState<string | undefined>(undefined)
  const [, setRevision] = useState(0)

  const load = (text: string, name: string) => {
    setError(undefined)
    const file = identifyImport(text, name)
    if (file.kind === 'error') {
      setError(file.reason)
      haptic.error()
      return
    }
    if (file.kind === 'backup') {
      setState({ step: 'backup', backup: file.backup, name })
      return
    }
    if (accounts.length === 0) {
      setError('Add an account first, so imported transactions have somewhere to go.')
      return
    }
    if (file.daybook) setState({ step: 'preview', plan: planDaybookImport(file.rows, accountId), name, rows: file.rows })
    else setState({ step: 'preview', plan: planStatementImport(file.rows, file.statement!.headerRow, file.statement!.columns, accountId), name, rows: file.rows, statement: file.statement })
  }

  const choose = async () => {
    try {
      const path = await pickDocument(['text/csv', 'text/comma-separated-values', 'application/csv', 'text/plain', 'application/json', 'application/vnd.ms-excel'])
      if (path === undefined) return
      if (/\.(xlsx?|pdf)$/i.test(path)) {
        setError('Daybook reads statements as CSV. In your bank’s website or app, download the statement as CSV (or open the Excel file and save it as CSV), then import that.')
        return
      }
      load(await readTextFile(path), fileName(path))
    } catch (problem) {
      setError(`That file could not be read: ${errorMessage(problem)}`)
    }
  }

  const changeAccount = (id: string) => {
    setAccountId(id)
    if (state.step === 'preview' && state.statement !== undefined) {
      setState({ ...state, plan: planStatementImport(state.rows, state.statement.headerRow, state.statement.columns, id) })
    }
  }

  const commit = async (plan: ImportPlan, name: string) => {
    try {
      const summary = await commitImport(plan, (done, total) => setState({ step: 'importing', done, total }))
      haptic.success()
      setState({ step: 'done', summary, name })
    } catch (problem) {
      haptic.error()
      setError(`Import stopped: ${errorMessage(problem)}. Rows already imported are kept; importing the same file again skips them as duplicates.`)
      setState({ step: 'choose' })
    }
  }

  return (
    <View layout={{ flex: 1 }}>
      <DetailScreen>
        {error !== undefined && (
          <Surface tone="sunken">
            <Row gap={space.sm} align="flex-start">
              <Badge label="Can’t import" tone="negative" icon="triangle-alert" />
            </Row>
            <Txt variant="callout" layout={{ marginTop: space.sm }}>
              {error}
            </Txt>
          </Surface>
        )}

        {state.step === 'choose' && (
          <>
            <Stack gap={space.md}>
              <Txt variant="title3">Bring in your history</Txt>
              <Txt variant="callout" tone="secondary">
                Import a bank or card statement saved as CSV, a CSV exported from Daybook, or a Daybook JSON backup. You will see every row before anything is saved.
              </Txt>
            </Stack>
            <Button title="Choose a file" icon="file-up" onPress={() => void choose()} />
            <Group title="Supported" footer="Statements are read on this device. Daybook finds the date, description and amount columns itself, including separate withdrawal and deposit columns.">
              <ListRow icon="landmark" title="Bank statement CSV" subtitle="HDFC, ICICI, SBI, Axis, Kotak and most other banks" />
              <ListRow icon="file-text" title="Daybook CSV" subtitle="Keeps IDs, categories, tags and splits" />
              <ListRow icon="database" title="Daybook JSON backup" subtitle="Merge or full restore" />
            </Group>
            <Button title="Try a sample statement" variant="secondary" icon="layers" onPress={() => load(buildSampleStatement(Date.now()), 'Sample HDFC statement.csv')} />
            <Txt variant="caption" tone="tertiary">
              The sample is made-up data in a real bank’s column layout, so you can see how importing works.
            </Txt>
          </>
        )}

        {state.step === 'backup' && (
          <RestoreCard
            backup={state.backup}
            onDone={(message) => {
              showToast({ message, icon: 'circle-check', tone: 'positive', durationMs: 6000 })
              navigation.goBack()
            }}
          />
        )}

        {state.step === 'preview' && <ImportPreview state={state} accounts={accounts} accountId={accountId} onAccount={changeAccount} onToggle={() => setRevision((value) => value + 1)} onCommit={() => void commit(state.plan, state.name)} onCancel={() => setState({ step: 'choose' })} />}

        {state.step === 'importing' && (
          <Surface>
            <Stack gap={space.md}>
              <Txt variant="headline">{`Importing ${state.done} of ${state.total}…`}</Txt>
              <ProgressBar ratio={state.total === 0 ? 1 : state.done / state.total} />
            </Stack>
          </Surface>
        )}

        {state.step === 'done' && (
          <Surface>
            <Stack gap={space.md}>
              <Badge label="Import complete" tone="positive" icon="circle-check" />
              <Txt variant="title3">{`${state.summary.imported} transaction${state.summary.imported === 1 ? '' : 's'} added`}</Txt>
              <Txt variant="callout" tone="secondary">
                {`From ${state.name}. ${state.summary.skippedDuplicates} left out as duplicates or by you.${state.summary.failed.length > 0 ? ` ${state.summary.failed.length} rows could not be saved.` : ''}`}
              </Txt>
              {state.summary.failed.slice(0, 5).map((item) => (
                <Txt key={item.row} variant="footnote" tone="tertiary">{`Row ${item.row}: ${item.reason}`}</Txt>
              ))}
              <Row gap={space.sm}>
                <Button title="View transactions" fill onPress={() => navigation.navigate('Tabs', { screen: 'Transactions' })} />
                <Button title="Import another" variant="secondary" fill onPress={() => setState({ step: 'choose' })} />
              </Row>
            </Stack>
          </Surface>
        )}
      </DetailScreen>
    </View>
  )
}

function ImportPreview({
  state,
  accounts,
  accountId,
  onAccount,
  onToggle,
  onCommit,
  onCancel,
}: {
  state: Extract<ImportState, { step: 'preview' }>
  accounts: ReturnType<typeof listAccounts>
  accountId: string
  onAccount: (id: string) => void
  onToggle: () => void
  onCommit: () => void
  onCancel: () => void
}) {
  const [showAll, setShowAll] = useState(false)
  const { plan } = state
  const included = plan.candidates.filter((candidate) => candidate.include)
  const duplicates = plan.candidates.filter((candidate) => candidate.duplicate !== undefined).length
  const money = included.reduce((sum, candidate) => sum + (candidate.draft.type === 'income' ? candidate.draft.amount : candidate.draft.type === 'expense' ? -candidate.draft.amount : 0), 0)
  const visible = showAll ? plan.candidates : plan.candidates.slice(0, 40)
  return (
    <>
      <Stack gap={space.xs}>
        <Txt variant="title3" lines={2}>
          {state.name}
        </Txt>
        <Txt variant="footnote" tone="secondary">
          {plan.mapping}
        </Txt>
      </Stack>
      <Row gap={space.sm}>
        <Surface layout={{ flex: 1 }} padding={space.md}>
          <Txt variant="caption" tone="secondary">
            New
          </Txt>
          <Txt variant="title3">{String(plan.candidates.length - duplicates)}</Txt>
        </Surface>
        <Surface layout={{ flex: 1 }} padding={space.md}>
          <Txt variant="caption" tone="secondary">
            Possible duplicates
          </Txt>
          <Txt variant="title3" tone={duplicates > 0 ? 'warning' : 'primary'}>
            {String(duplicates)}
          </Txt>
        </Surface>
        <Surface layout={{ flex: 1 }} padding={space.md}>
          <Txt variant="caption" tone="secondary">
            Unreadable
          </Txt>
          <Txt variant="title3">{String(plan.skipped.length)}</Txt>
        </Surface>
      </Row>
      {plan.kind === 'statement' && (
        <Stack gap={space.sm}>
          <Txt variant="footnote" tone="secondary" weight="semibold">
            IMPORT INTO
          </Txt>
          <Row gap={space.xs} layout={{ flexWrap: 'wrap' }}>
            {accounts.map((account) => (
              <Chip key={account.id} label={account.name} selected={account.id === accountId} onPress={() => onAccount(account.id)} />
            ))}
          </Row>
        </Stack>
      )}
      <Group title={`Rows · tap to include or leave out`} footer={plan.skipped.length > 0 ? `Not readable: ${plan.skipped.slice(0, 4).map((item) => `row ${item.row} (${item.reason.toLowerCase()})`).join(', ')}${plan.skipped.length > 4 ? '…' : ''}` : undefined}>
        {visible.map((candidate) => (
          <Pressable
            key={candidate.row}
            mode="tap"
            onPress={() => {
              candidate.include = !candidate.include
              haptic.selection()
              onToggle()
            }}
          >
            <Row gap={space.md} layout={{ paddingHorizontal: space.lg, paddingVertical: space.md }}>
              <Checkbox checked={candidate.include} />
              <Stack gap={2} layout={{ flex: 1 }}>
                <Txt variant="subhead" weight="medium" lines={1}>
                  {candidate.draft.merchant.length > 0 ? candidate.draft.merchant : candidate.draft.note}
                </Txt>
                <Txt variant="caption" tone={candidate.duplicate !== undefined ? 'warning' : 'tertiary'} lines={1}>
                  {candidate.duplicate !== undefined ? `Possible duplicate · ${candidate.duplicate.reason}` : `${shortDate(candidate.draft.occurredAt)} · row ${candidate.row}`}
                </Txt>
              </Stack>
              <Txt variant="subhead" weight="semibold" tabular tone={candidate.draft.type === 'income' ? 'positive' : 'primary'}>
                {formatMoney(candidate.draft.type === 'income' ? candidate.draft.amount : -candidate.draft.amount, { signed: candidate.draft.type === 'income' })}
              </Txt>
            </Row>
          </Pressable>
        ))}
        {!showAll && plan.candidates.length > visible.length && <ListRow title={`Show all ${plan.candidates.length} rows`} onPress={() => setShowAll(true)} />}
      </Group>
      <Stack gap={space.sm}>
        <Button title={`Import ${included.length} transaction${included.length === 1 ? '' : 's'}`} icon="download" disabled={included.length === 0} onPress={onCommit} />
        <Txt variant="caption" tone="tertiary" align="center">{`Net effect ${formatMoney(money, { signed: true })}. Categories are suggested and can be changed later.`}</Txt>
        <Button title="Choose a different file" variant="ghost" onPress={onCancel} />
      </Stack>
    </>
  )
}

// ---------------------------------------------------------------------------------------------
// Backup

export function BackupScreen() {
  const lastBackupAt = usePref('lastBackupAt')
  const [busy, setBusy] = useState(false)
  const [restore, setRestore] = useState<BackupFile | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const [includeImages, setIncludeImages] = useState(true)

  const backUp = async () => {
    setBusy(true)
    try {
      const now = Date.now()
      const backup = includeImages ? await withAttachments(createBackup(now)) : createBackup(now)
      const name = `Daybook-backup-${isoDate(now)}.json`
      // One copy stays on the device; the share sheet sends another wherever the user wants.
      const local = documentsPath('backups', name)
      const shared = `${exportsDirectory()}/${name}`
      const text = JSON.stringify(backup)
      await writeFile(local, text)
      await writeFile(shared, text)
      setPref('lastBackupAt', now)
      haptic.success()
      await shareFile(shared, 'application/json', name)
    } catch (problem) {
      haptic.error()
      setError(errorMessage(problem))
    } finally {
      setBusy(false)
    }
  }

  const choose = async () => {
    setError(undefined)
    try {
      const path = await pickDocument(['application/json', 'text/plain'])
      if (path === undefined) return
      const file = identifyImport(await readTextFile(path), fileName(path))
      if (file.kind === 'backup') setRestore(file.backup)
      else setError(file.kind === 'error' ? file.reason : 'This is not a Daybook backup. Use Import for CSV files.')
    } catch (problem) {
      setError(errorMessage(problem))
    }
  }

  return (
    <View layout={{ flex: 1 }}>
      <DetailScreen>
        <Surface>
          <Stack gap={space.md}>
            <Row gap={space.sm}>
              <Badge label={lastBackupAt > 0 ? `Last backup ${shortDate(lastBackupAt)}` : 'Never backed up'} tone={lastBackupAt > 0 ? 'positive' : 'warning'} icon={lastBackupAt > 0 ? 'circle-check' : 'triangle-alert'} />
            </Row>
            <Txt variant="callout" tone="secondary">
              A backup is one JSON file with everything in Daybook. A copy is kept on this device and the share sheet lets you save another to Files, Google Drive, iCloud Drive or email.
            </Txt>
            <Row>
              <Stack gap={2} layout={{ flex: 1 }}>
                <Txt variant="bodyMedium" lines={1}>
                  Include bill images
                </Txt>
                <Txt variant="caption" tone="secondary">
                  Larger file, but scanned bills come back after a restore on a new phone.
                </Txt>
              </Stack>
              <Switch value={includeImages} onChange={setIncludeImages} />
            </Row>
            <Button title="Back up now" icon="database" loading={busy} onPress={() => void backUp()} />
          </Stack>
        </Surface>

        <Group title="Restore" footer="You choose whether to add missing records or replace everything. Daybook never overwrites your data without asking.">
          <ListRow icon="rotate-ccw" title="Restore from a backup file" onPress={() => void choose()} />
        </Group>
        {error !== undefined && (
          <Txt variant="callout" tone="negative">
            {error}
          </Txt>
        )}
        {restore !== undefined && (
          <RestoreCard
            backup={restore}
            onDone={(message) => {
              setRestore(undefined)
              showToast({ message, icon: 'circle-check', tone: 'positive', durationMs: 6000 })
            }}
          />
        )}
        <Txt variant="caption" tone="tertiary">
          {`Backups are readable JSON, not encrypted, so keep them somewhere private. Older backups restore into newer versions of Daybook.`}
        </Txt>
      </DetailScreen>
      <ToastHost bottomOffset={40} />
    </View>
  )
}
