import { useEffect, useMemo, useState } from 'react'
import { Platform } from 'nitro-ui-core'
import { Image, View } from 'nitro-ui-renderer'
import logo from '../assets/brand/logo.png'
import { Biometrics, LocalNotifications, PermissionState, SmsInbox, SpeechRecognizer } from 'app-device'
import { bootTimings } from '../app/bootstrap'
import { Field, OptionRow, TextField } from '../components/Form'
import { Notice } from '../components/Notice'
import { DetailScreen } from '../components/Screen'
import { databaseBytes, runCsvBenchmark, runQueryBenchmarks, type BenchmarkResult, type FileBenchmark } from '../data/benchmarks'
import { getSchemaVersion, notifyChanged, query, run, useTablesVersion } from '../data/db'
import { listAccounts } from '../data/entities'
import { setPref, usePref } from '../data/prefs'
import { clearStressData, generateStressData, stressDataCount } from '../data/seed'
import { countTransactions } from '../data/transactions'
import { formatCount } from '../domain/money'
import { useAppNavigation } from '../navigation/types'
import { documentsPath, fileExists, fileSize, removeFile, resolveStoredPath } from '../platform/files'
import { haptic } from '../platform/haptics'
import { biometryLabel, disableAppLock, enableAppLock, GRACE_MS } from '../services/appLock'
import { notificationPermission, requestNotificationPermission, syncScheduledNotifications } from '../services/notifications'
import { space, usePalette } from '../theme'
import { Badge, Button, Group, ListRow, Row, Segmented, Stack, Surface, Switch, Txt } from '../ui/primitives'
import { showToast, ToastHost } from '../ui/Toast'

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function formatMs(ms: number): string {
  return ms < 10 ? `${ms.toFixed(2)} ms` : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`
}

const permissionLabels: Record<PermissionState, string> = {
  [PermissionState.Granted]: 'Allowed',
  [PermissionState.Denied]: 'Not allowed',
  [PermissionState.NotDetermined]: 'Not asked yet',
}

// Appearance ---------------------------------------------------------------------------------------

export function AppearanceScreen() {
  const theme = usePref('theme')
  const name = usePref('displayName')
  const haptics = usePref('haptics')
  const hideAmounts = usePref('hideAmounts')
  return (
    <DetailScreen>
      <Field label="Theme">
        <Segmented
          options={[
            { value: 'system', label: 'Automatic' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
          value={theme}
          onChange={(value) => setPref('theme', value)}
        />
      </Field>
      <Field label="Your name" hint="Used in the greeting on Home. It never leaves this device.">
        <TextField value={name} placeholder="Optional" onChange={(text) => setPref('displayName', text.trim().slice(0, 40))} />
      </Field>
      <Group title="Feel">
        <ListRow icon="smartphone" title="Haptics" subtitle="A light tap when you press and confirm" trailing={<Switch value={haptics} onChange={(value) => setPref('haptics', value)} />} />
        <ListRow icon="eye-off" title="Hide amounts" subtitle="Show •••• in place of balances, for using Daybook in public" trailing={<Switch value={hideAmounts} onChange={(value) => setPref('hideAmounts', value)} />} />
      </Group>
    </DetailScreen>
  )
}

// Notifications -------------------------------------------------------------------------------------

const reminderHours = [
  { value: 18, label: '6 PM' },
  { value: 20, label: '8 PM' },
  { value: 21, label: '9 PM' },
  { value: 22, label: '10 PM' },
] as const

export function NotificationsScreen() {
  const daily = usePref('dailyReminder')
  const hour = usePref('dailyReminderHour')
  const weekly = usePref('weeklySummary')
  const budgets = usePref('budgetAlerts')
  const bills = usePref('billReminders')
  const unusual = usePref('unusualSpendAlerts')
  const [permission, setPermission] = useState<PermissionState | undefined>(undefined)
  const [pending, setPending] = useState<number | undefined>(undefined)

  const refresh = async () => {
    setPermission(await notificationPermission())
    setPending((await LocalNotifications.pendingIds()).length)
  }
  useEffect(() => {
    void refresh()
  }, [])
  // Every change reschedules from current data, so the list of pending notifications stays exact.
  useEffect(() => {
    if (permission !== PermissionState.Granted) return
    void syncScheduledNotifications().then(refresh)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [daily, hour, weekly, bills, permission])

  const allow = async () => {
    const granted = await requestNotificationPermission()
    await refresh()
    if (!granted) showToast({ message: 'Notifications stay off. You can allow them later in system settings.', icon: 'bell', tone: 'neutral' })
  }

  const toggle = (key: 'dailyReminder' | 'weeklySummary' | 'budgetAlerts' | 'billReminders' | 'unusualSpendAlerts') => (value: boolean) => setPref(key, value)

  return (
    <View layout={{ flex: 1 }}>
      <DetailScreen>
        <Txt variant="callout" tone="secondary">
          Every notification is built and scheduled on this phone. Nothing is sent from a server.
        </Txt>
        {permission === PermissionState.NotDetermined && (
          <Surface padding={space.lg}>
            <Stack gap={space.md}>
              <Txt variant="headline">Allow notifications</Txt>
              <Txt variant="callout" tone="secondary">
                Daybook needs your permission before it can remind you about bills or warn you about a budget.
              </Txt>
              <Button title="Allow notifications" icon="bell" onPress={() => void allow()} />
            </Stack>
          </Surface>
        )}
        {permission === PermissionState.Denied && (
          <Notice
            icon="bell"
            tone="warning"
            title="Notifications are off for Daybook"
            message={Platform.OS === 'ios' ? 'Turn them on in the Settings app under Notifications › Daybook. Your choices below are kept for when you do.' : 'Turn them on in system settings under Apps › Daybook › Notifications. Your choices below are kept for when you do.'}
          />
        )}

        <Group title="Summaries">
          <ListRow icon="calendar-clock" title="Daily summary" subtitle="What you spent today, or a nudge to log it" trailing={<Switch value={daily} onChange={toggle('dailyReminder')} />} />
          {daily && (
            <View layout={{ paddingHorizontal: space.lg, paddingVertical: space.md }}>
              <OptionRow options={reminderHours} value={(reminderHours.find((item) => item.value === hour)?.value ?? 21) as (typeof reminderHours)[number]['value']} onChange={(value) => setPref('dailyReminderHour', value)} />
            </View>
          )}
          <ListRow icon="chart-column" title="Weekly summary" subtitle="Sunday at 7 PM, compared with the week before" trailing={<Switch value={weekly} onChange={toggle('weeklySummary')} />} />
        </Group>

        <Group title="Alerts" footer="Alerts are checked whenever your data changes, including scans, SMS and bank syncs.">
          <ListRow icon="target" title="Budget alerts" subtitle="At your alert level and when a budget runs out" trailing={<Switch value={budgets} onChange={toggle('budgetAlerts')} />} />
          <ListRow icon="repeat" title="Bills and subscriptions" subtitle="Before each due date, as set on the bill" trailing={<Switch value={bills} onChange={toggle('billReminders')} />} />
          <ListRow icon="triangle-alert" title="Unusual spending" subtitle="An expense several times your usual for its category" trailing={<Switch value={unusual} onChange={toggle('unusualSpendAlerts')} />} />
        </Group>

        {permission === PermissionState.Granted && pending !== undefined && (
          <Txt variant="footnote" tone="tertiary" layout={{ marginHorizontal: space.lg }}>
            {pending === 0 ? 'Nothing is scheduled right now.' : `${pending} ${pending === 1 ? 'notification is' : 'notifications are'} scheduled on this phone.`}
          </Txt>
        )}
      </DetailScreen>
      <ToastHost bottomOffset={40} />
    </View>
  )
}

// Privacy -------------------------------------------------------------------------------------------

function storedBills(): { count: number; bytes: number } {
  const paths = query<{ receipt_path: string }>('SELECT DISTINCT receipt_path FROM transactions WHERE receipt_path IS NOT NULL').map((row) => resolveStoredPath(row.receipt_path))
  let bytes = 0
  let count = 0
  for (const path of paths) {
    if (!fileExists(path)) continue
    count += 1
    bytes += fileSize(path)
  }
  return { count, bytes }
}

export function PrivacyScreen() {
  const navigation = useAppNavigation()
  const appLock = usePref('appLock')
  const keepBills = usePref('keepBillImages')
  const version = useTablesVersion(['transactions'])
  const bills = useMemo(() => storedBills(), [version])
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [lockMessage, setLockMessage] = useState<string | undefined>(undefined)
  const [permissions, setPermissions] = useState<{ label: string; state: string }[]>([])
  const secure = Biometrics.isDeviceSecure()
  const method = biometryLabel()

  useEffect(() => {
    void (async () => {
      const rows = [
        { label: 'Notifications', state: permissionLabels[await LocalNotifications.permissionState()] },
        { label: 'Microphone and speech', state: permissionLabels[await SpeechRecognizer.permissionState()] },
      ]
      if (SmsInbox.isSupported) rows.push({ label: 'SMS', state: permissionLabels[await SmsInbox.permissionState()] })
      setPermissions(rows)
    })()
  }, [])

  const setLock = async (value: boolean) => {
    setLockMessage(undefined)
    if (value) {
      const result = await enableAppLock()
      if (result.ok) haptic.success()
      else if (result.message !== undefined) setLockMessage(result.message)
      return
    }
    // Turning protection off needs the owner too.
    try {
      if (await Biometrics.authenticate('Turn off app lock')) disableAppLock()
    } catch (error) {
      setLockMessage(errorMessage(error))
    }
  }

  const deleteBills = () => {
    const paths = query<{ receipt_path: string }>('SELECT DISTINCT receipt_path FROM transactions WHERE receipt_path IS NOT NULL').map((row) => resolveStoredPath(row.receipt_path))
    for (const path of paths) removeFile(path)
    // Also clears any image left behind by an interrupted scan.
    removeFile(documentsPath('receipts'))
    run('UPDATE transactions SET receipt_path = NULL WHERE receipt_path IS NOT NULL')
    notifyChanged('transactions')
    setConfirmDelete(false)
    haptic.success()
    showToast({ message: 'Bill images deleted. The transactions are kept.', icon: 'trash-2' })
  }

  return (
    <View layout={{ flex: 1 }}>
      <DetailScreen>
        <Group title="App lock" footer={secure ? `Asks for ${method} when Daybook opens, and when you come back after more than ${GRACE_MS / 1000} seconds away. Daybook never sees your biometrics or passcode.` : undefined}>
          <ListRow icon="lock" title="Require unlock" subtitle={secure ? `Uses ${method}` : 'Needs a device passcode or screen lock'} trailing={<Switch value={appLock} disabled={!secure && !appLock} onChange={(value) => void setLock(value)} />} />
        </Group>
        {lockMessage !== undefined && <Notice icon="circle-alert" tone="warning" message={lockMessage} />}

        <Group title="Assistant">
          <ListRow icon="bot" title="Cloud assistant" subtitle="Not set up in this build. Answers come from data on this phone." trailing={<Badge label="Not available" tone="neutral" />} />
        </Group>

        <Group title="Bills you scan" footer={bills.count === 0 ? 'No bill images are stored.' : `${bills.count} ${bills.count === 1 ? 'image' : 'images'}, ${formatBytes(bills.bytes)}, kept in Daybook’s private storage.`}>
          <ListRow icon="image" title="Keep bill images" subtitle="Attach the photo to the transaction you save" trailing={<Switch value={keepBills} onChange={(value) => setPref('keepBillImages', value)} />} />
          {bills.count > 0 &&
            (confirmDelete ? (
              <View layout={{ flexDirection: 'row', gap: space.sm, padding: space.md }}>
                <Button title="Cancel" variant="secondary" fill onPress={() => setConfirmDelete(false)} />
                <Button title={`Delete ${bills.count}`} variant="destructive" icon="trash-2" fill onPress={deleteBills} />
              </View>
            ) : (
              <ListRow icon="trash-2" title="Delete stored bill images" destructive onPress={() => setConfirmDelete(true)} />
            ))}
        </Group>

        {Platform.OS === 'android' && (
          <Group title="SMS">
            <ListRow icon="message-square-text" title="SMS detection" subtitle="Bank and UPI alerts are read on this phone only" onPress={() => navigation.navigate('SmsInbox')} />
          </Group>
        )}

        <Group title="Stays on this phone">
          <ListRow icon="database" title="Your transactions, budgets and goals" subtitle="In a local database. There is no Daybook account or server." />
          <ListRow icon="scan-text" title="Bill text recognition" subtitle={Platform.OS === 'ios' ? 'Apple Vision, on the device' : 'ML Kit, on the device'} />
          <ListRow icon="link" title="Bank consent keys" subtitle={Platform.OS === 'ios' ? 'In the iOS Keychain, never in backups' : 'Encrypted with the Android Keystore, excluded from backups'} />
        </Group>

        <Group title="Can leave this phone">
          <ListRow icon="mic" title="Voice entry" subtitle={Platform.OS === 'ios' ? 'If on-device recognition isn’t available for Indian English, Apple processes the audio.' : 'If offline recognition isn’t installed, Google may process the audio.'} />
          <ListRow icon="upload" title="Exports and backups" subtitle="Only when you share or save them yourself" />
        </Group>

        <Group title="Permissions">
          {permissions.map((item) => (
            <ListRow key={item.label} title={item.label} value={item.state} />
          ))}
        </Group>
      </DetailScreen>
      <ToastHost bottomOffset={40} />
    </View>
  )
}

// Benchmarks ----------------------------------------------------------------------------------------

const STRESS_COUNT = 10_000

export function BenchmarksScreen() {
  const palette = usePalette()
  const version = useTablesVersion(['transactions'])
  const stats = useMemo(() => ({ total: countTransactions(), stress: stressDataCount(), bytes: databaseBytes() }), [version])
  const [results, setResults] = useState<BenchmarkResult[]>([])
  const [file, setFile] = useState<FileBenchmark | undefined>(undefined)
  const [busy, setBusy] = useState<'queries' | 'stress' | 'clear' | undefined>(undefined)
  const [stressTime, setStressTime] = useState<{ inserted: number; milliseconds: number } | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)

  const runAll = async () => {
    setBusy('queries')
    setError(undefined)
    setResults([])
    setFile(undefined)
    try {
      const collected: BenchmarkResult[] = []
      await runQueryBenchmarks((result) => {
        collected.push(result)
        setResults([...collected])
      })
      const account = listAccounts()[0]
      if (account !== undefined) setFile(await runCsvBenchmark(account.id))
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setBusy(undefined)
    }
  }

  const addStress = async () => {
    setBusy('stress')
    setError(undefined)
    try {
      setStressTime(await generateStressData(STRESS_COUNT))
      notifyChanged('transactions')
      // Earlier timings were for a different amount of data.
      setResults([])
      setFile(undefined)
      haptic.success()
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setBusy(undefined)
    }
  }

  const clearStress = () => {
    setBusy('clear')
    const removed = clearStressData()
    setBusy(undefined)
    setStressTime(undefined)
    setResults([])
    setFile(undefined)
    showToast({ message: `Removed ${formatCount(removed)} stress-test transactions`, icon: 'trash-2' })
  }

  return (
    <View layout={{ flex: 1 }}>
      <DetailScreen>
        <Txt variant="callout" tone="secondary">
          Measured on this phone with the data it holds now. Each query runs once to warm up, then 7 times; the median is shown.
        </Txt>

        <Surface padding={space.lg}>
          <Row justify="space-between">
            <Stack gap={2}>
              <Txt variant="caption" tone="secondary">
                TRANSACTIONS
              </Txt>
              <Txt variant="title2" tabular>
                {formatCount(stats.total)}
              </Txt>
            </Stack>
            <Stack gap={2} layout={{ alignItems: 'flex-end' }}>
              <Txt variant="caption" tone="secondary">
                DATABASE
              </Txt>
              <Txt variant="title2" tabular>
                {formatBytes(stats.bytes)}
              </Txt>
            </Stack>
          </Row>
        </Surface>

        <Group title="Stress test" footer="Adds synthetic expenses over the last two years, tagged “stress-test” and marked as sample data, so they can be removed without touching anything else.">
          <ListRow icon="layers" title={`Add ${formatCount(STRESS_COUNT)} transactions`} subtitle={stressTime === undefined ? (stats.stress > 0 ? `${formatCount(stats.stress)} stress-test rows loaded` : 'Inserted in batches of 2,000') : `Inserted ${formatCount(stressTime.inserted)} in ${formatMs(stressTime.milliseconds)}`} trailing={busy === 'stress' ? <Badge label="Adding…" tone="info" /> : undefined} onPress={busy === undefined ? () => void addStress() : undefined} />
          {stats.stress > 0 && <ListRow icon="trash-2" title="Remove stress-test data" destructive onPress={busy === undefined ? clearStress : undefined} />}
        </Group>

        <Button title={busy === 'queries' ? 'Running…' : results.length > 0 ? 'Run again' : 'Run benchmarks'} icon="zap" loading={busy === 'queries'} disabled={busy !== undefined} onPress={() => void runAll()} />
        {error !== undefined && <Notice icon="circle-alert" tone="negative" message={error} />}

        {results.length > 0 && (
          <Group title="Queries">
            {results.map((result) => (
              <ListRow key={result.name} title={result.name} subtitle={result.detail} value={formatMs(result.medianMs)} valueTone={result.medianMs > 100 ? 'warning' : 'positive'} />
            ))}
          </Group>
        )}

        {file !== undefined && (
          <Group title="Files" footer="The export is written to the cache folder and deleted straight after. The import is planned but not saved.">
            <ListRow title="CSV export" subtitle={`${formatCount(file.rows)} rows, ${formatBytes(file.exportBytes)}`} value={formatMs(file.exportMs)} />
            <ListRow title="CSV read and import plan" subtitle="Parse, match accounts and categories, find duplicates" value={formatMs(file.parseMs)} />
          </Group>
        )}

        <Group title="Last launch" footer="Startup is timed from when the JavaScript runtime starts, so native launch before that isn’t included. Memory use can’t be measured from inside this build; use Xcode Instruments or Android Studio’s profiler for that.">
          <ListRow title="Open database and migrate" value={formatMs(bootTimings.databaseMs)} />
          <ListRow title="Startup work before first screen" value={formatMs(bootTimings.bootstrapMs)} />
          <ListRow title="JavaScript ready to first screen" value={formatMs(bootTimings.jsUptimeAtReadyMs)} />
        </Group>
        <View layout={{ height: 1 }} style={{ background: palette.canvas }} />
      </DetailScreen>
      <ToastHost bottomOffset={40} />
    </View>
  )
}

// About ---------------------------------------------------------------------------------------------

const notices: { name: string; use: string; license: string }[] = [
  { name: 'NitroUI and Nitro Modules', use: 'Native UI and the bridge to native code', license: 'MIT' },
  { name: 'React', use: 'Component model', license: 'MIT' },
  { name: 'SQLite', use: 'On-device database and full-text search', license: 'Public domain' },
  { name: 'MMKV', use: 'Preferences', license: 'BSD-3-Clause' },
  { name: 'simdutf-swift', use: 'Text processing in the native runtime', license: 'MIT' },
  { name: 'Lucide', use: 'Icons', license: 'ISC' },
  { name: 'Geist', use: 'Typeface', license: 'OFL-1.1' },
  { name: 'Google ML Kit', use: 'Text recognition and document scanning on Android', license: 'ML Kit Terms of Service' },
]

export function AboutScreen() {
  const palette = usePalette()
  return (
    <DetailScreen>
      <Stack gap={space.sm} layout={{ alignItems: 'center', paddingVertical: space.lg }}>
        <Image image={logo} resizeMode="contain" layout={{ width: 72, height: 72 }} />
        <Txt variant="title2">Daybook</Txt>
        <Txt variant="footnote" tone="secondary">
          Version 1.0.0 · Database schema v{getSchemaVersion()}
        </Txt>
      </Stack>
      <Txt variant="callout" tone="secondary" align="center">
        A personal finance tracker that keeps your money data on your phone.
      </Txt>
      <Group title="Open-source software" footer="Full license texts are in THIRD_PARTY_NOTICES.md in the source code.">
        {notices.map((item) => (
          <ListRow key={item.name} title={item.name} subtitle={item.use} value={item.license} />
        ))}
      </Group>
    </DetailScreen>
  )
}
