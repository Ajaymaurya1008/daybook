import { useMemo, useState } from 'react'
import { AmountField, Field, FormScreen, HuePicker, OptionRow, TextField } from '../components/Form'
import { DetailScreen } from '../components/Screen'
import { netWorth } from '../data/analytics'
import { useTablesVersion } from '../data/db'
import { accountBalances, archiveAccount, createAccount, getAccount, listAccounts, updateAccount } from '../data/entities'
import { formatMoney } from '../domain/money'
import { accountKindIcons, accountKindLabels, type AccountKind } from '../domain/types'
import { useAppNavigation, useParams } from '../navigation/types'
import { haptic } from '../platform/haptics'
import { space, usePalette, type CategoryHue } from '../theme'
import { Amount } from '../ui/Amount'
import { Button, HueIcon, Pressable, Row, SectionHeader, Stack, Surface, Txt } from '../ui/primitives'
import { showToast } from '../ui/Toast'

export function AccountsScreen() {
  const navigation = useAppNavigation()
  const palette = usePalette()
  const version = useTablesVersion(['accounts', 'transactions'])
  const data = useMemo(
    () => ({ worth: netWorth(), balances: accountBalances(), active: listAccounts(), archived: listAccounts(true).filter((account) => account.archived) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version],
  )
  const groups: AccountKind[] = ['bank', 'credit_card', 'wallet', 'cash']

  return (
    <DetailScreen>
      <Surface tone="raised" padding={space.xl} layout={{ gap: space.md }}>
        <Txt variant="subhead" tone="secondary" lines={1}>
          Net worth across accounts
        </Txt>
        <Amount value={data.worth.total} variant="display" splitFraction animated />
        <Row gap={space.xl}>
          <Stack gap={2}>
            <Txt variant="caption" tone="secondary" lines={1}>
              Assets
            </Txt>
            <Txt variant="callout" tabular tone="positive" lines={1}>
              {formatMoney(data.worth.assets, { decimals: 'never' })}
            </Txt>
          </Stack>
          <Stack gap={2}>
            <Txt variant="caption" tone="secondary" lines={1}>
              Owed
            </Txt>
            <Txt variant="callout" tabular tone={data.worth.liabilities > 0 ? 'negative' : 'secondary'} lines={1}>
              {formatMoney(data.worth.liabilities, { decimals: 'never' })}
            </Txt>
          </Stack>
        </Row>
      </Surface>

      {groups.map((kind) => {
        const accounts = data.active.filter((account) => account.kind === kind)
        if (accounts.length === 0) return null
        return (
          <Stack key={kind} gap={space.sm}>
            <SectionHeader title={accountKindLabels[kind]} />
            <Surface padding={0} layout={{ overflow: 'hidden' }}>
              {accounts.map((account) => {
                const balance = data.balances.get(account.id) ?? 0
                return (
                  <Pressable key={account.id} onPress={() => navigation.navigate('AccountEdit', { id: account.id })} pressedScale={0.99} layout={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md }}>
                    <HueIcon icon={accountKindIcons[account.kind]} hue={account.hue} size={40} />
                    <Stack gap={2} layout={{ flex: 1 }}>
                      <Txt variant="bodyMedium" lines={1}>
                        {account.name}
                      </Txt>
                      <Txt variant="caption" tone="tertiary" lines={1}>
                        {[account.institution, account.last4.length > 0 ? `•• ${account.last4}` : ''].filter((part) => part.length > 0).join(' · ') || accountKindLabels[account.kind]}
                      </Txt>
                    </Stack>
                    <Stack gap={2} layout={{ alignItems: 'flex-end' }}>
                      <Amount value={balance} variant="callout" color={balance < 0 ? palette.negative : undefined} />
                      {account.kind === 'credit_card' && balance < 0 && (
                        <Txt variant="caption" tone="tertiary" lines={1}>
                          outstanding
                        </Txt>
                      )}
                    </Stack>
                  </Pressable>
                )
              })}
            </Surface>
          </Stack>
        )
      })}

      <Button title="Add account" icon="plus" variant="secondary" onPress={() => navigation.navigate('AccountEdit')} />
      <Button title="Link a bank account" icon="link" variant="ghost" onPress={() => navigation.navigate('BankLink')} />

      {data.archived.length > 0 && (
        <Stack gap={space.sm}>
          <SectionHeader title="Archived" />
          <Surface padding={0} layout={{ overflow: 'hidden' }}>
            {data.archived.map((account) => (
              <Row key={account.id} layout={{ paddingHorizontal: space.lg, paddingVertical: space.md }}>
                <Txt variant="body" tone="secondary" layout={{ flex: 1 }} lines={1}>
                  {account.name}
                </Txt>
                <Button title="Restore" size="sm" variant="ghost" onPress={() => archiveAccount(account.id, false)} />
              </Row>
            ))}
          </Surface>
        </Stack>
      )}
      <Txt variant="caption" tone="tertiary" align="center">
        Balances are calculated from the opening balance and every confirmed transaction. They are not fetched from your bank.
      </Txt>
    </DetailScreen>
  )
}

export function AccountEditScreen() {
  const navigation = useAppNavigation()
  const params = useParams('AccountEdit')
  const existing = useMemo(() => (params?.id === undefined ? undefined : getAccount(params.id)), [params?.id])
  const [name, setName] = useState(existing?.name ?? '')
  const [kind, setKind] = useState<AccountKind>(existing?.kind ?? 'bank')
  const [institution, setInstitution] = useState(existing?.institution ?? '')
  const [last4, setLast4] = useState(existing?.last4 ?? '')
  const [opening, setOpening] = useState<number | undefined>(existing === undefined ? undefined : Math.abs(existing.openingBalance))
  const [hue, setHue] = useState<CategoryHue>(existing?.hue ?? 'iris')
  const [error, setError] = useState<string | undefined>(undefined)
  const credit = kind === 'credit_card'

  const save = () => {
    if (name.trim().length === 0) return setError('Name the account.')
    if (last4.length > 0 && !/^\d{4}$/.test(last4.trim())) return setError('Last four digits must be four numbers.')
    // Credit cards store what is owed as a negative opening balance.
    const openingBalance = (opening ?? 0) * (credit ? -1 : 1)
    if (existing === undefined) createAccount({ name, kind, institution, last4, openingBalance, hue })
    else updateAccount(existing.id, { name, institution, last4, openingBalance, hue })
    haptic.success()
    showToast({ message: existing === undefined ? 'Account added' : 'Account saved', icon: 'landmark', tone: 'positive' })
    navigation.goBack()
  }

  return (
    <FormScreen title={existing === undefined ? 'New account' : 'Edit account'} onClose={() => navigation.goBack()} onSave={save}>
      {existing === undefined && (
        <Field label="Type">
          <OptionRow value={kind} onChange={setKind} options={(['bank', 'credit_card', 'wallet', 'cash'] as AccountKind[]).map((value) => ({ value, label: accountKindLabels[value] }))} />
        </Field>
      )}
      <Field label="Name">
        <TextField value={name} placeholder={credit ? 'HDFC Millennia' : kind === 'wallet' ? 'Paytm Wallet' : kind === 'cash' ? 'Cash' : 'SBI Savings'} onChange={setName} />
      </Field>
      {kind !== 'cash' && (
        <Field label={kind === 'wallet' ? 'Provider' : 'Bank'}>
          <TextField value={institution} placeholder={kind === 'wallet' ? 'Paytm, PhonePe, Amazon Pay' : 'HDFC Bank'} onChange={setInstitution} />
        </Field>
      )}
      {(kind === 'bank' || credit) && (
        <Field label="Last 4 digits (optional)" hint="Used to match bank SMS alerts to this account. Never the full number.">
          <TextField value={last4} placeholder="1234" onChange={setLast4} />
        </Field>
      )}
      <Field label={credit ? 'Amount owed when you started' : 'Balance when you started'} hint={existing === undefined ? 'Daybook adds and subtracts your transactions from this.' : 'Changing this shifts the current balance by the same amount.'}>
        <AmountField value={opening} onChange={setOpening} />
      </Field>
      <Field label="Colour">
        <HuePicker value={hue} onChange={setHue} />
      </Field>
      {error !== undefined && (
        <Txt variant="footnote" tone="negative">
          {error}
        </Txt>
      )}
      {existing !== undefined && (
        <Button
          title="Archive account"
          variant="ghost"
          icon="eye-off"
          onPress={() => {
            archiveAccount(existing.id, true)
            showToast({ message: `${existing.name} archived. Its transactions are kept.`, icon: 'eye-off' })
            navigation.goBack()
          }}
        />
      )}
    </FormScreen>
  )
}
