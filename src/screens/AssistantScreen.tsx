import { useEffect, useMemo, useRef, useState } from 'react'
import { TextInput, View, type TextInputRef } from 'nitro-ui-renderer'
import { cancelAction, clearConversation, confirmAction, ask, undoAction, useConversation, type ActionState, type Exchange } from '../assistant/conversation'
import type { Basis, Block, Section, Target } from '../assistant/engine'
import { activeProvider } from '../assistant/providers'
import { Screen } from '../components/Screen'
import { useTablesVersion } from '../data/db'
import { getTransaction } from '../data/transactions'
import type { Transaction } from '../domain/types'
import { TransactionRow } from '../components/TransactionRow'
import { useAppNavigation, useParams, type TransactionPrefill } from '../navigation/types'
import { haptic } from '../platform/haptics'
import { radius, space, usePalette, useTheme } from '../theme'
import { Amount } from '../ui/Amount'
import { RankBar } from '../ui/charts'
import { Badge, Button, Chip, HueIcon, Icon, IconButton, Row, Stack, Surface, Txt, type IconName } from '../ui/primitives'
import { Pressable } from '../ui/Pressable'
import { showToast, ToastHost } from '../ui/Toast'

const starters = ['How much did I spend this month?', 'Where did most of my money go?', 'Compare my spending with last month', 'Which subscriptions are recurring?', 'How much can I save this month?', 'Anything unusual?']

const basisStyle: Record<Basis, { label: string; icon: IconName; tone: 'info' | 'warning' | 'accent' }> = {
  actual: { label: 'From your transactions', icon: 'database', tone: 'info' },
  estimate: { label: 'Estimate', icon: 'trending-up', tone: 'warning' },
  suggestion: { label: 'Suggestion', icon: 'sparkle', tone: 'accent' },
}

type Go = (target: Target) => void

export function AssistantScreen() {
  const navigation = useAppNavigation()
  const palette = usePalette()
  const params = useParams('Assistant')
  const conversation = useConversation()
  const input = useRef<TextInputRef | null>(null)
  const [draft, setDraft] = useState('')

  const submit = (text: string) => {
    if (text.trim().length === 0) return
    input.current?.setText('')
    setDraft('')
    input.current?.blur()
    haptic.selection()
    void ask(text)
  }

  // Questions handed over from voice entry or elsewhere.
  const handled = useRef<string | undefined>(undefined)
  useEffect(() => {
    const prompt = params?.prompt
    if (prompt === undefined || prompt === handled.current) return
    handled.current = prompt
    void ask(prompt)
  }, [params?.prompt])

  const go: Go = (target) => (navigation.navigate as (name: string, params?: object) => void)(target.screen, target.params)
  const provider = activeProvider()

  return (
    <View layout={{ flex: 1 }}>
      <Screen
        title="Assistant"
        eyebrow="Answers from your data on this phone"
        actions={conversation.length > 0 ? <IconButton name="rotate-ccw" onPress={clearConversation} /> : undefined}
        contentLayout={{ gap: space.xl }}
      >
        <Row gap={space.sm} align="flex-end" layout={{ paddingLeft: space.lg, paddingRight: space.xs, paddingVertical: space.xs }} style={{ background: palette.surface, cornerRadius: radius.lg }}>
          <TextInput
            ref={input}
            multiline
            defaultValue=""
            placeholder="Ask about your money"
            onTextChanged={(change) => setDraft(change.text)}
            // Return sends, like a search field, instead of adding a new line.
            onBeforeTextChange={(edit) => {
              if (!edit.proposedText.includes('\n')) return edit.proposedText
              submit(edit.proposedText.replace(/\n/g, ' '))
              return ''
            }}
            layout={{ flex: 1, height: 44, paddingVertical: space.sm }}
          />
          <Pressable
            onPress={() => submit(draft)}
            pressedScale={0.9}
            haptic={false}
            layout={{ width: 40, height: 40, marginBottom: 2, alignItems: 'center', justifyContent: 'center' }}
            style={{ background: draft.trim().length > 0 ? palette.accent : palette.surfaceSunken, cornerRadius: 20 }}
          >
            <Icon name="send" size={18} color={draft.trim().length > 0 ? palette.textOnAccent : palette.textTertiary} />
          </Pressable>
        </Row>

        {conversation.length === 0 ? (
          <Intro onAsk={submit} providerName={provider.name} />
        ) : (
          conversation.map((exchange, index) => <ExchangeView key={exchange.id} exchange={exchange} latest={index === 0} onAsk={submit} go={go} />)
        )}
      </Screen>
      <ToastHost />
    </View>
  )
}

function Intro({ onAsk, providerName }: { onAsk: (text: string) => void; providerName: string }) {
  const navigation = useAppNavigation()
  return (
    <Stack gap={space.xl}>
      <Stack gap={space.sm}>
        <Txt variant="caption" tone="secondary">
          TRY ASKING
        </Txt>
        <Row gap={space.xs} layout={{ flexWrap: 'wrap' }}>
          {starters.map((starter) => (
            <Chip key={starter} label={starter} onPress={() => onAsk(starter)} />
          ))}
        </Row>
      </Stack>
      <Surface tone="sunken" layout={{ gap: space.md }}>
        <Row gap={space.md} align="flex-start">
          <Icon name="shield-check" size={20} />
          <Stack gap={space.xs} layout={{ flex: 1 }}>
            <Txt variant="headline">How answers are made</Txt>
            <Txt variant="footnote" tone="secondary">
              {`${providerName} figure out what you’re asking, on this phone. Totals come straight from your transactions with ordinary arithmetic, so nothing is guessed. Estimates and suggestions are labelled as such.`}
            </Txt>
            <Txt variant="footnote" tone="secondary">
              No AI model reads your data in this build, and nothing is sent anywhere. Changes such as adding an expense or a budget happen only after you confirm.
            </Txt>
          </Stack>
        </Row>
        <Button title="Privacy details" variant="ghost" size="sm" icon="shield-check" onPress={() => navigation.navigate('Privacy')} layout={{ alignSelf: 'flex-start' }} />
      </Surface>
    </Stack>
  )
}

function ExchangeView({ exchange, latest, onAsk, go }: { exchange: Exchange; latest: boolean; onAsk: (text: string) => void; go: Go }) {
  const palette = usePalette()
  return (
    <Stack gap={space.md}>
      <View layout={{ alignSelf: 'flex-end', maxWidth: '85%', paddingHorizontal: space.lg, paddingVertical: space.sm }} style={{ background: palette.accentSoft, cornerRadius: radius.lg }}>
        <Txt variant="bodyMedium" color={palette.accent}>
          {exchange.question}
        </Txt>
      </View>
      {exchange.error !== undefined && (
        <Surface>
          <Txt variant="body" tone="negative">{`Something went wrong: ${exchange.error}`}</Txt>
        </Surface>
      )}
      {exchange.answer === undefined && exchange.error === undefined && (
        <Txt variant="footnote" tone="tertiary">
          Working it out…
        </Txt>
      )}
      {exchange.answer !== undefined && (
        <Stack gap={space.md}>
          <Row gap={space.md} align="flex-start">
            <HueIcon icon="sparkles" hue="iris" size={28} rounded="circle" />
            <Txt variant="body" layout={{ flex: 1 }}>
              {exchange.answer.text}
            </Txt>
          </Row>
          {exchange.answer.sections.map((section, index) => (
            <SectionView key={index} section={section} sectionIndex={index} exchange={exchange} go={go} />
          ))}
          {latest && exchange.answer.followUps.length > 0 && (
            <Row gap={space.xs} layout={{ flexWrap: 'wrap' }}>
              {exchange.answer.followUps.map((followUp) => (
                <Chip key={followUp} label={followUp} size="sm" onPress={() => onAsk(followUp)} />
              ))}
            </Row>
          )}
        </Stack>
      )}
    </Stack>
  )
}

function SectionView({ section, sectionIndex, exchange, go }: { section: Section; sectionIndex: number; exchange: Exchange; go: Go }) {
  const style = basisStyle[section.basis]
  return (
    <Surface layout={{ gap: space.md }}>
      <Badge label={style.label} icon={style.icon} tone={style.tone} />
      {section.blocks.map((block, index) => (
        <BlockView key={index} block={block} basis={section.basis} actionKey={`${sectionIndex}.${index}`} exchange={exchange} go={go} />
      ))}
      {section.note !== undefined && (
        <Txt variant="caption" tone="tertiary">
          {section.note}
        </Txt>
      )}
    </Surface>
  )
}

function BlockView({ block, basis, actionKey, exchange, go }: { block: Block; basis: Basis; actionKey: string; exchange: Exchange; go: Go }) {
  const palette = usePalette()
  const theme = useTheme()
  switch (block.type) {
    case 'text':
      return (
        <Txt variant="footnote" tone="secondary">
          {block.text}
        </Txt>
      )
    case 'metric':
      return (
        <Stack gap={2}>
          <Txt variant="caption" tone="secondary">
            {block.label}
          </Txt>
          {/* Projections are rounded to the rupee so they don't look more precise than they are. */}
          <Amount value={block.amount} variant="title2" tone={block.tone ?? 'primary'} decimals={basis === 'actual' ? 'auto' : 'never'} />
          {block.detail !== undefined && (
            <Txt variant="caption" tone="tertiary">
              {block.detail}
            </Txt>
          )}
        </Stack>
      )
    case 'bars': {
      const max = Math.max(1, ...block.items.map((item) => item.amount))
      return (
        <Stack gap={space.md}>
          {block.items.map((item) => {
            const content = (
              <Stack gap={2}>
                <Row justify="space-between">
                  <Txt variant="callout" lines={1} layout={{ flex: 1 }}>
                    {item.label}
                  </Txt>
                  <Txt variant="caption" tone="tertiary">
                    {item.detail}
                  </Txt>
                  <Amount value={item.amount} variant="callout" decimals="never" />
                </Row>
                <RankBar ratio={item.amount / max} color={theme.hue(item.hue)} />
              </Stack>
            )
            return item.target === undefined ? (
              <View key={item.label}>{content}</View>
            ) : (
              <Pressable key={item.label} onPress={() => go(item.target!)} pressedScale={0.98}>
                {content}
              </Pressable>
            )
          })}
        </Stack>
      )
    }
    case 'transactions':
      return <TransactionsBlock items={block.items} go={go} />
    case 'rows':
      return (
        <Stack gap={space.md}>
          {block.items.map((item, index) => {
            const content = (
              <Row gap={space.md}>
                <HueIcon icon={item.icon} hue={item.hue} size={32} />
                <Stack gap={1} layout={{ flex: 1 }}>
                  <Txt variant="callout" lines={1}>
                    {item.title}
                  </Txt>
                  {item.subtitle !== undefined && (
                    <Txt variant="caption" tone="secondary" lines={2}>
                      {item.subtitle}
                    </Txt>
                  )}
                </Stack>
                {item.value !== undefined && (
                  <Txt variant="callout" tabular>
                    {item.value}
                  </Txt>
                )}
                {item.target !== undefined && <Icon name="chevron-right" size={14} color={palette.textTertiary} />}
              </Row>
            )
            return item.target === undefined ? (
              <View key={index}>{content}</View>
            ) : (
              <Pressable key={index} onPress={() => go(item.target!)} pressedScale={0.98}>
                {content}
              </Pressable>
            )
          })}
        </Stack>
      )
    case 'link':
      return <Button title={block.label} icon={block.icon} variant="ghost" size="sm" trailingIcon="chevron-right" onPress={() => go(block.target)} layout={{ alignSelf: 'flex-start' }} />
    case 'action':
      return <ActionCard block={block} state={exchange.actions[actionKey] ?? { step: 'pending' }} exchangeId={exchange.id} actionKey={actionKey} go={go} />
  }
}

/** Re-reads the rows when data changes, so an edit or a confirmed action shows up in older answers too. */
function TransactionsBlock({ items, go }: { items: Transaction[]; go: Go }) {
  const version = useTablesVersion(['transactions', 'categories'])
  const current = useMemo(
    () => items.map((item) => getTransaction(item.id)).filter((item): item is Transaction => item !== undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, version],
  )
  if (current.length === 0) return <Txt variant="footnote" tone="tertiary">These transactions have since been deleted.</Txt>
  return (
    <View layout={{ marginHorizontal: -space.lg }}>
      {current.map((transaction) => (
        <TransactionRow key={transaction.id} transaction={transaction} showDate onPress={() => go({ screen: 'TransactionDetail', params: { id: transaction.id } })} />
      ))}
    </View>
  )
}

function ActionCard({ block, state, exchangeId, actionKey, go }: { block: Extract<Block, { type: 'action' }>; state: ActionState; exchangeId: number; actionKey: string; go: Go }) {
  const palette = usePalette()
  const action = block.action
  const edit =
    action.kind === 'create_transaction'
      ? () => {
          const draft = action.draft
          const prefill: TransactionPrefill = { type: draft.type, amount: draft.amount, merchant: draft.merchant, note: draft.note, categoryId: draft.categoryId ?? undefined, accountId: draft.accountId, occurredAt: draft.occurredAt, paymentMethod: draft.paymentMethod, source: 'assistant' }
          cancelAction(exchangeId, actionKey)
          go({ screen: 'AddTransaction', params: { prefill } })
        }
      : undefined
  return (
    <Stack gap={space.md} layout={{ padding: space.md }} style={{ background: palette.surfaceSunken, cornerRadius: radius.md }}>
      <Stack gap={space.xs}>
        <Txt variant="headline">{block.summary}</Txt>
        {block.details.map((detail) => (
          <Txt key={detail} variant="footnote" tone="secondary">
            {detail}
          </Txt>
        ))}
      </Stack>
      {state.step === 'pending' && (
        <Stack gap={space.sm}>
          <Row gap={space.sm}>
            <Button title="Cancel" variant="secondary" fill onPress={() => cancelAction(exchangeId, actionKey)} />
            <Button
              title="Confirm"
              icon="check"
              fill
              onPress={() => {
                const message = confirmAction(exchangeId, actionKey, action)
                if (message === undefined) {
                  haptic.error()
                  return
                }
                haptic.success()
                showToast({ message, icon: 'circle-check', tone: 'positive', action: { label: 'Undo', onPress: () => undoAction(exchangeId, actionKey) } })
              }}
            />
          </Row>
          {edit !== undefined && <Button title="Edit details first" variant="ghost" size="sm" icon="pencil" onPress={edit} />}
        </Stack>
      )}
      {state.step === 'done' && (
        <Row gap={space.sm}>
          <Icon name="circle-check" size={16} color={palette.positive} />
          <Txt variant="footnote" tone="positive" layout={{ flex: 1 }}>
            {state.message}
          </Txt>
          <Button title="Undo" variant="ghost" size="sm" icon="undo-2" onPress={() => undoAction(exchangeId, actionKey)} />
        </Row>
      )}
      {state.step === 'undone' && <Txt variant="footnote" tone="tertiary">Undone.</Txt>}
      {state.step === 'cancelled' && <Txt variant="footnote" tone="tertiary">Cancelled. Nothing was changed.</Txt>}
      {state.step === 'failed' && <Txt variant="footnote" tone="negative">{`Couldn’t do that: ${state.message}`}</Txt>}
    </Stack>
  )
}
