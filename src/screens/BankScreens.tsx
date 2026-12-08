import { useEffect, useMemo, useState } from 'react'
import { View } from 'nitro-ui-renderer'
import { Platform } from 'nitro-ui-core'
import { FormScreen } from '../components/Form'
import { Notice } from '../components/Notice'
import { DetailScreen } from '../components/Screen'
import { getProvider, importedTransactionCount, linkAccounts, listBankLinks, providers, revokeBankLink, syncBankLinks, type BankLink, type DiscoveredAccount, type SyncSummary } from '../data/bank'
import { useTablesVersion } from '../data/db'
import { DAY, longDate, relativeDayLabel, timeOfDay } from '../domain/dates'
import { useAppNavigation, useParams } from '../navigation/types'
import { haptic } from '../platform/haptics'
import { space, usePalette } from '../theme'
import { Amount } from '../ui/Amount'
import { Badge, Button, Checkbox, Group, Icon, ListRow, Row, Stack, Surface, Txt } from '../ui/primitives'
import { Pressable } from '../ui/Pressable'
import { Sheet } from '../ui/Sheet'
import { showToast, ToastHost } from '../ui/Toast'

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function when(time: number, now = Date.now()): string {
  if (now - time < 60_000) return 'just now'
  return `${relativeDayLabel(time, now)}, ${timeOfDay(time)}`
}

const typeLabels: Record<DiscoveredAccount['type'], string> = { savings: 'Savings account', current: 'Current account', credit_card: 'Credit card' }

function syncMessage(summary: SyncSummary): string {
  if (summary.fetched === 0) return 'Up to date. Nothing new since the last sync.'
  const parts = [`${summary.added} new`]
  if (summary.matched > 0) parts.push(`${summary.matched} already in Daybook`)
  if (summary.transfers > 0) parts.push(`${summary.transfers} ${summary.transfers === 1 ? 'transfer' : 'transfers'} between your accounts`)
  return parts.join(' · ')
}

// Connections ------------------------------------------------------------------------------------

export function BankLinkScreen() {
  const navigation = useAppNavigation()
  const palette = usePalette()
  const version = useTablesVersion(['bank_links', 'accounts'])
  const links = useMemo(() => listBankLinks(), [version])
  const active = links.filter((link) => link.status !== 'revoked')
  const revoked = links.filter((link) => link.status === 'revoked')
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const [revoking, setRevoking] = useState<BankLink | undefined>(undefined)

  const sync = async () => {
    setSyncing(true)
    setError(undefined)
    try {
      const summary = await syncBankLinks(active)
      haptic.success()
      showToast({ message: `Synced. ${syncMessage(summary)}`, icon: 'refresh-cw', tone: 'positive' })
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setSyncing(false)
    }
  }

  const live = providers.find((provider) => !provider.demo)!
  const demo = providers.find((provider) => provider.demo)!

  return (
    <View layout={{ flex: 1 }}>
      <DetailScreen>
        <Stack gap={space.md}>
          <Txt variant="title2">Bank connections</Txt>
          <Txt variant="callout" tone="secondary">
            In India, apps read bank data through RBI-licensed Account Aggregators. You approve exactly what is shared and for how long, Daybook never sees your bank password, and you can revoke access any time.
          </Txt>
        </Stack>

        {error !== undefined && <Notice icon="circle-alert" tone="negative" title="Sync failed" message={error} />}

        {active.length > 0 && (
          <Stack gap={space.md}>
            <Row justify="space-between">
              <Txt variant="caption" tone="secondary" layout={{ marginLeft: space.lg }}>
                LINKED ACCOUNTS
              </Txt>
              <Button title={syncing ? 'Syncing' : 'Sync now'} icon="refresh-cw" size="sm" variant="tonal" loading={syncing} disabled={syncing || !active.some((link) => link.status === 'active')} onPress={() => void sync()} />
            </Row>
            {active.map((link) => (
              <LinkCard key={link.id} link={link} onRevoke={() => setRevoking(link)} onRenew={() => navigation.navigate('BankConsent', { providerId: link.providerId })} />
            ))}
          </Stack>
        )}

        <Group title="Connect" footer="Linked accounts sync only when you tap Sync now. Transactions already in Daybook from a scan, SMS or manual entry are matched, not added twice.">
          <ListRow icon="landmark" title={live.name} subtitle="Not available in this build" trailing={<Badge label="Unavailable" tone="neutral" />} />
          <ListRow icon="circle-dashed" title="Try with demo accounts" subtitle="Sample bank data generated on this phone. No real bank is contacted." onPress={() => navigation.navigate('BankConsent', { providerId: demo.id })} />
        </Group>

        <Notice icon="info" title="Why real banks can’t be connected here" message={live.unavailableReason ?? ''} />

        {revoked.length > 0 && (
          <Group title="Disconnected" footer="Daybook can no longer fetch data for these accounts. Transactions you kept are still in your history.">
            {revoked.map((link) => (
              <ListRow key={link.id} icon="x" title={`${link.fipName} ${link.maskedNumber}`} subtitle={`${typeLabels[link.accountType]} · linked ${longDate(link.linkedAt)}`} />
            ))}
          </Group>
        )}

        <Pressable onPress={() => navigation.navigate('ImportData')} layout={{ alignSelf: 'center', paddingVertical: space.sm }}>
          <Row gap={space.xs}>
            <Icon name="file-up" size={15} color={palette.accent} />
            <Txt variant="subhead" tone="accent">
              Import a bank statement instead
            </Txt>
          </Row>
        </Pressable>
      </DetailScreen>
      {revoking !== undefined && <RevokeSheet link={revoking} onClose={() => setRevoking(undefined)} />}
      <ToastHost bottomOffset={40} />
    </View>
  )
}

function LinkCard({ link, onRevoke, onRenew }: { link: BankLink; onRevoke: () => void; onRenew: () => void }) {
  const palette = usePalette()
  const expiresSoon = link.status === 'active' && link.consentExpiresAt - Date.now() < 14 * DAY
  return (
    <Surface padding={space.lg}>
      <Stack gap={space.md}>
        <Row gap={space.md} align="flex-start">
          <View layout={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }} style={{ background: palette.surfaceSunken, cornerRadius: 12, cornerCurve: 'continuous' }}>
            <Icon name={link.accountType === 'credit_card' ? 'credit-card' : 'landmark'} size={20} color={palette.textSecondary} />
          </View>
          <Stack gap={2} layout={{ flex: 1 }}>
            <Txt variant="bodyMedium" lines={1}>
              {link.fipName}
            </Txt>
            <Txt variant="footnote" tone="secondary">
              {typeLabels[link.accountType]} · {link.maskedNumber}
            </Txt>
          </Stack>
          {link.status === 'expired' ? <Badge label="Consent expired" tone="warning" /> : link.isDemo ? <Badge label="Demo data" tone="info" icon="circle-dashed" /> : <Badge label="Active" tone="positive" />}
        </Row>
        <Stack gap={2}>
          <Txt variant="caption" tone="secondary">
            {link.accountType === 'credit_card' ? 'OUTSTANDING' : 'BALANCE'}
          </Txt>
          {link.balance === null ? (
            <Txt variant="callout" tone="tertiary">
              Not synced yet
            </Txt>
          ) : (
            <Amount value={link.accountType === 'credit_card' ? Math.abs(link.balance) : link.balance} variant="title2" />
          )}
          {link.balanceAt !== null && (
            <Txt variant="footnote" tone="tertiary">
              As reported {when(link.balanceAt)}
            </Txt>
          )}
        </Stack>
        <Stack gap={space.xs}>
          <Txt variant="footnote" tone="secondary">
            Last synced: {link.lastSyncAt === null ? 'never' : when(link.lastSyncAt)}
          </Txt>
          <Txt variant="footnote" tone={expiresSoon || link.status === 'expired' ? 'warning' : 'secondary'}>
            {link.status === 'expired' ? `Consent ended ${longDate(link.consentExpiresAt)}` : `Consent valid until ${longDate(link.consentExpiresAt)}`}
          </Txt>
        </Stack>
        <Row gap={space.sm}>
          {(link.status === 'expired' || expiresSoon) && <Button title="Renew consent" size="sm" variant="tonal" onPress={onRenew} />}
          <Button title="Disconnect" size="sm" variant="ghost" icon="x" onPress={onRevoke} />
        </Row>
      </Stack>
    </Surface>
  )
}

function RevokeSheet({ link, onClose }: { link: BankLink; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const count = useMemo(() => importedTransactionCount(link), [link])
  const revoke = async (deleteImported: boolean) => {
    setBusy(true)
    try {
      const removed = await revokeBankLink(link, deleteImported)
      haptic.success()
      showToast({ message: deleteImported ? `Disconnected. ${removed} imported ${removed === 1 ? 'transaction' : 'transactions'} deleted.` : 'Disconnected. Imported transactions are kept.', icon: 'x' })
      onClose()
    } catch (failure) {
      showToast({ message: `Couldn’t disconnect: ${errorMessage(failure)}`, icon: 'circle-alert', tone: 'negative' })
      setBusy(false)
    }
  }
  return (
    <Sheet visible title={`Disconnect ${link.maskedNumber}?`} onClose={onClose} height={410}>
      <Stack gap={space.md} layout={{ paddingHorizontal: space.lg }}>
        <Txt variant="callout" tone="secondary">
          {link.isDemo
            ? 'This removes the demo consent from secure storage. No more data will be fetched.'
            : 'This revokes the consent and removes its key from secure storage. No more data will be fetched.'}
        </Txt>
        <Txt variant="footnote" tone="tertiary">
          If you delete imported entries, payments between this and your other accounts stay on the other account, so its balance doesn’t change.
        </Txt>
        <Button title="Disconnect, keep transactions" variant="secondary" disabled={busy} onPress={() => void revoke(false)} />
        <Button title={count === 0 ? 'Disconnect' : `Disconnect and delete ${count} imported`} variant="destructive" disabled={busy} onPress={() => void revoke(true)} />
      </Stack>
    </Sheet>
  )
}

// Consent -----------------------------------------------------------------------------------------

export function BankConsentScreen() {
  const navigation = useAppNavigation()
  const palette = usePalette()
  const { providerId } = useParams('BankConsent')
  const provider = getProvider(providerId)
  const [accounts, setAccounts] = useState<DiscoveredAccount[] | undefined>(undefined)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  useEffect(() => {
    if (provider === undefined || !provider.available) return
    provider
      .discover()
      .then((found) => {
        setAccounts(found)
        setSelected(new Set(found.map((item) => item.ref)))
      })
      .catch((failure) => setError(errorMessage(failure)))
  }, [provider])

  if (provider === undefined || !provider.available) {
    return (
      <FormScreen title="Link accounts" onClose={() => navigation.goBack()}>
        <Notice icon="circle-alert" tone="warning" title="Not available" message={provider?.unavailableReason ?? 'This provider is not available in this build.'} />
      </FormScreen>
    )
  }

  const consent = provider.consent
  const approve = async () => {
    const chosen = (accounts ?? []).filter((item) => selected.has(item.ref))
    setBusy(true)
    setError(undefined)
    try {
      const links = await linkAccounts(provider, chosen)
      const summary = await syncBankLinks(links)
      haptic.success()
      navigation.goBack()
      showToast({ message: `${links.length === 1 ? 'Account' : `${links.length} accounts`} linked. ${syncMessage(summary)}`, icon: 'link', tone: 'positive' })
    } catch (failure) {
      setError(errorMessage(failure))
      setBusy(false)
    }
  }

  const toggle = (ref: string) => {
    const next = new Set(selected)
    if (next.has(ref)) next.delete(ref)
    else next.add(ref)
    setSelected(next)
  }

  return (
    <FormScreen title="Review consent" onClose={() => navigation.goBack()}>
      {provider.demo && (
        <Notice
          icon="circle-dashed"
          tone="warning"
          title="Demo, not a real bank"
          message="This walks through the Account Aggregator consent flow with sample data generated on your phone. The accounts it creates are marked as sample data and can be cleared from Settings."
        />
      )}

      <Group title={`${provider.name} is requesting`}>
        <ListRow icon="target" title="Purpose" subtitle={consent.purpose} />
        <ListRow icon="file-text" title="Information" subtitle={consent.dataTypes.join(', ')} />
        <ListRow icon="history" title="History" subtitle={`Last ${consent.historyDays} days of transactions`} />
        <ListRow icon="refresh-cw" title="How often" subtitle={consent.frequency} />
        <ListRow icon="calendar" title="Valid for" subtitle={`${consent.validForDays} days, until ${longDate(Date.now() + consent.validForDays * DAY)}. Revoke any time.`} />
      </Group>

      <Stack gap={space.sm}>
        <Txt variant="caption" tone="secondary" layout={{ marginLeft: space.lg }}>
          ACCOUNTS FOUND
        </Txt>
        <Surface padding={0} layout={{ overflow: 'hidden' }}>
          {accounts === undefined ? (
            <Txt variant="callout" tone="secondary" layout={{ padding: space.lg }}>
              Looking for accounts…
            </Txt>
          ) : (
            accounts.map((item) => (
              <Pressable key={item.ref} mode="tap" onPress={() => toggle(item.ref)} haptic="selection" layout={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: 12 }}>
                <Checkbox checked={selected.has(item.ref)} />
                <Stack gap={2} layout={{ flex: 1 }}>
                  <Txt variant="bodyMedium" lines={1}>
                    {item.fipName}
                  </Txt>
                  <Txt variant="footnote" tone="secondary">
                    {typeLabels[item.type]} · {item.maskedNumber}
                  </Txt>
                </Stack>
                <Icon name={item.type === 'credit_card' ? 'credit-card' : 'landmark'} size={18} color={palette.textTertiary} />
              </Pressable>
            ))
          )}
        </Surface>
      </Stack>

      {error !== undefined && <Notice icon="circle-alert" tone="negative" message={error} />}

      <Stack gap={space.sm}>
        <Button title={provider.demo ? 'Approve (demo)' : 'Approve'} size="lg" loading={busy} disabled={busy || selected.size === 0} onPress={() => void approve()} />
        <Button title="Deny" variant="ghost" disabled={busy} onPress={() => navigation.goBack()} />
        <Txt variant="footnote" tone="tertiary" align="center">
          The consent key is kept in {Platform.OS === 'ios' ? 'the iOS Keychain' : 'the Android Keystore'} on this phone and deleted when you disconnect.
        </Txt>
      </Stack>
    </FormScreen>
  )
}
