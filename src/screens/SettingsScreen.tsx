import { useMemo, useState } from 'react'
import { Platform } from 'nitro-ui-core'
import { View } from 'nitro-ui-renderer'
import { Screen } from '../components/Screen'
import { clearSampleEverywhere, eraseEverything } from '../data/reset'
import { countTransactions, pendingTransactions } from '../data/transactions'
import { useTablesVersion } from '../data/db'
import { listAccounts, listCategories } from '../data/entities'
import { getPref, setPref, usePref } from '../data/prefs'
import { hasSampleData, seedSampleData } from '../data/seed'
import { currencies, setActiveCurrency } from '../domain/money'
import { useAppNavigation } from '../navigation/types'
import { haptic } from '../platform/haptics'
import { space } from '../theme'
import { Button, Group, ListRow, Row, Stack, Switch, Txt } from '../ui/primitives'
import { Sheet } from '../ui/Sheet'
import { showToast, ToastHost } from '../ui/Toast'

const themeLabels = { system: 'Match system', light: 'Light', dark: 'Dark' } as const

export function SettingsScreen() {
  const navigation = useAppNavigation()
  const version = useTablesVersion(['transactions', 'accounts', 'categories'])
  const theme = usePref('theme')
  const currency = usePref('currency')
  const haptics = usePref('haptics')
  const hideAmounts = usePref('hideAmounts')
  const appLock = usePref('appLock')
  const [sheet, setSheet] = useState<'currency' | 'sample' | 'erase' | undefined>(undefined)
  const [eraseConfirm, setEraseConfirm] = useState(false)
  const stats = useMemo(
    () => ({ transactions: countTransactions(), accounts: listAccounts().length, categories: listCategories().length, pending: pendingTransactions().length, sample: hasSampleData() }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version],
  )

  return (
    <View layout={{ flex: 1 }}>
      <Screen title="Settings" eyebrow={`${stats.transactions} transactions · ${stats.accounts} accounts`}>
        <Group title="Money">
          <ListRow icon="landmark" title="Accounts" value={String(stats.accounts)} onPress={() => navigation.navigate('Accounts')} />
          <ListRow icon="target" title="Budgets" onPress={() => navigation.navigate('Budgets')} />
          <ListRow icon="piggy-bank" title="Goals" onPress={() => navigation.navigate('Goals')} />
          <ListRow icon="repeat" title="Bills & subscriptions" onPress={() => navigation.navigate('Recurring')} />
          <ListRow icon="tag" title="Categories" value={String(stats.categories)} onPress={() => navigation.navigate('Categories')} />
          <ListRow icon="sparkles" title="Learned rules" onPress={() => navigation.navigate('Rules')} />
        </Group>

        <Group title="Automatic entry" footer="Detection runs on this device. Nothing is uploaded.">
          <ListRow icon="list-checks" title="Review detected" value={stats.pending > 0 ? String(stats.pending) : undefined} valueTone={stats.pending > 0 ? 'warning' : undefined} onPress={() => navigation.navigate('Review')} />
          <ListRow icon="message-square-text" title="SMS detection" subtitle={Platform.OS === 'android' ? 'Read bank and UPI alerts with your permission' : 'Not available on iPhone'} onPress={() => navigation.navigate('SmsInbox')} />
          <ListRow icon="scan-text" title="Scan a bill" onPress={() => navigation.navigate('Scan')} />
          <ListRow icon="mic" title="Voice entry" onPress={() => navigation.navigate('Voice')} />
          <ListRow icon="link" title="Bank connections" subtitle="Account Aggregator" onPress={() => navigation.navigate('BankLink')} />
        </Group>

        <Group title="Preferences">
          <ListRow icon="moon" title="Appearance" value={themeLabels[theme]} onPress={() => navigation.navigate('Appearance')} />
          <ListRow icon="indian-rupee" title="Currency" value={currency} onPress={() => setSheet('currency')} />
          <ListRow icon="bell" title="Notifications" onPress={() => navigation.navigate('Notifications')} />
          <ListRow icon="smartphone" title="Haptics" trailing={<Switch value={haptics} onChange={(value) => setPref('haptics', value)} />} />
          <ListRow icon="eye-off" title="Hide amounts" subtitle="Show •••• in place of balances" trailing={<Switch value={hideAmounts} onChange={(value) => setPref('hideAmounts', value)} />} />
        </Group>

        <Group title="Privacy & security">
          <ListRow icon="shield-check" title="Privacy" subtitle="What stays on this device" onPress={() => navigation.navigate('Privacy')} />
          <ListRow icon="lock" title="App lock" value={appLock ? 'On' : 'Off'} onPress={() => navigation.navigate('Privacy')} />
          <ListRow icon="bot" title="Cloud assistant" value="Not available" onPress={() => navigation.navigate('Privacy')} />
        </Group>

        <Group title="Data">
          <ListRow icon="file-down" title="Export" subtitle="CSV, Excel, JSON or PDF" onPress={() => navigation.navigate('ExportData')} />
          <ListRow icon="file-up" title="Import" subtitle="Bank statement CSV or a Daybook file" onPress={() => navigation.navigate('ImportData')} />
          <ListRow icon="database" title="Backup & restore" onPress={() => navigation.navigate('Backup')} />
          <ListRow icon="layers" title="Sample data" value={stats.sample ? 'Loaded' : 'None'} onPress={() => setSheet('sample')} />
        </Group>

        <Group title="Advanced">
          <ListRow icon="zap" title="Performance" subtitle="Benchmarks and a 10,000-transaction stress test" onPress={() => navigation.navigate('Benchmarks')} />
          <ListRow icon="info" title="About Daybook" onPress={() => navigation.navigate('About')} />
          <ListRow icon="trash-2" title="Erase all data" destructive onPress={() => setSheet('erase')} />
        </Group>
      </Screen>

      <Sheet visible={sheet === 'currency'} title="Currency" onClose={() => setSheet(undefined)} height={460}>
        <Stack gap={space.xs}>
          {currencies.map((item) => (
            <ListRow
              key={item.code}
              title={`${item.symbol.trim()}  ${item.name}`}
              value={item.code === currency ? 'Selected' : item.code}
              valueTone={item.code === currency ? 'accent' : undefined}
              onPress={() => {
                setPref('currency', item.code)
                setActiveCurrency(item.code)
                setSheet(undefined)
                haptic.selection()
              }}
            />
          ))}
          <Txt variant="caption" tone="tertiary" layout={{ marginTop: space.sm }}>
            Changes how amounts are shown. Existing amounts are not converted.
          </Txt>
        </Stack>
      </Sheet>

      <Sheet visible={sheet === 'sample'} title="Sample data" onClose={() => setSheet(undefined)} height={280}>
        <Stack gap={space.lg}>
          <Txt variant="callout" tone="secondary">
            {stats.sample ? 'Six months of realistic transactions, budgets and goals are loaded so you can explore. Clearing removes only sample records; anything you added stays.' : 'Load six months of realistic Indian sample transactions to explore charts and insights. You can clear them at any time.'}
          </Txt>
          {stats.sample ? (
            <Button
              title="Clear sample data"
              variant="destructive"
              icon="trash-2"
              onPress={() => {
                setSheet(undefined)
                void clearSampleEverywhere().then(
                  () => {
                    haptic.success()
                    showToast({ message: 'Sample data cleared', icon: 'circle-check', tone: 'positive' })
                  },
                  (error: unknown) => showToast({ message: `Couldn’t clear sample data: ${error instanceof Error ? error.message : String(error)}`, icon: 'circle-alert', tone: 'negative' }),
                )
              }}
            />
          ) : (
            <Button
              title="Load sample data"
              icon="layers"
              onPress={() => {
                setSheet(undefined)
                void seedSampleData().then((count) => showToast({ message: `Loaded ${count} sample transactions`, icon: 'layers', tone: 'positive' }))
              }}
            />
          )}
        </Stack>
      </Sheet>

      <Sheet
        visible={sheet === 'erase'}
        title="Erase all data?"
        onClose={() => {
          setSheet(undefined)
          setEraseConfirm(false)
        }}
        height={300}
      >
        <Stack gap={space.lg}>
          <Txt variant="callout" tone="secondary">
            Every transaction, account, budget, goal, rule, bank connection and attached bill on this device is deleted. This cannot be undone. Export or back up first if you might need it.
          </Txt>
          <Row gap={space.sm}>
            <Button title="Back up first" variant="secondary" fill onPress={() => {
              setSheet(undefined)
              navigation.navigate('Backup')
            }} />
            <Button
              title={eraseConfirm ? 'Tap again to erase' : 'Erase'}
              variant="destructive"
              fill
              onPress={() => {
                if (!eraseConfirm) {
                  setEraseConfirm(true)
                  haptic.warning()
                  return
                }
                setEraseConfirm(false)
                setSheet(undefined)
                void eraseEverything().then(
                  () => {
                    haptic.success()
                    showToast({ message: 'All data erased', icon: 'trash-2' })
                  },
                  (error: unknown) => showToast({ message: `Erase didn’t finish: ${error instanceof Error ? error.message : String(error)}`, icon: 'circle-alert', tone: 'negative' }),
                )
              }}
            />
          </Row>
          <Txt variant="caption" tone="tertiary">
            {`Preferences such as theme (${getPref('theme')}) are kept.`}
          </Txt>
        </Stack>
      </Sheet>
      <ToastHost />
    </View>
  )
}
