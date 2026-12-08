import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Image, TextInput, View, type TextInputRef } from 'nitro-ui-renderer'
import { ImageFactory } from 'nitro-ui-renderer/hybrids'
import { Platform } from 'nitro-ui-core'
import { PermissionState, SmsInbox, SpeechRecognizer, TextScanner, type ScanResult } from 'app-device'
import { BottomBar, Notice } from '../components/Notice'
import { DetailScreen } from '../components/Screen'
import { getCategory, listAccounts } from '../data/entities'
import { useTablesVersion } from '../data/db'
import { setPref, usePref } from '../data/prefs'
import { deletePendingSmsTransactions, importSmsMessages, pendingSmsCount, type SmsScanSummary } from '../data/smsImport'
import { scanSmsInbox } from '../services/smsScan'
import { createTransaction, deleteTransactions, findLikelyDuplicate, suggestCategoryFor } from '../data/transactions'
import { parseBill, type BillFields } from '../domain/bill'
import { longDate, shortDate } from '../domain/dates'
import { formatMoney } from '../domain/money'
import { parsePhrase, type PhraseEntry } from '../domain/phrase'
import { parseBankSms } from '../domain/sms'
import { paymentMethodLabels } from '../domain/types'
import { useAppNavigation } from '../navigation/types'
import { documentsPath, pickDocument, removeFile, toStoredPath } from '../platform/files'
import { haptic } from '../platform/haptics'
import { radius, space, usePalette, withAlpha } from '../theme'
import { Badge, Button, Chip, Group, Icon, ListRow, Row, Stack, Surface, Switch, Txt, type IconName } from '../ui/primitives'
import { Pressable } from '../ui/Pressable'
import { showToast, ToastHost } from '../ui/Toast'

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

// Bill scanner -----------------------------------------------------------------------------------

type LoadedImage = Awaited<ReturnType<typeof ImageFactory.loadFromFileAsync>>

type ScanState =
  | { step: 'choose' }
  | { step: 'reading'; label: string }
  | { step: 'result'; scan: ScanResult; fields: BillFields; image?: LoadedImage }

function receiptPathForNow(): string {
  return documentsPath('receipts', `bill-${Date.now()}.jpg`)
}

export function ScanScreen() {
  const navigation = useAppNavigation()
  const palette = usePalette()
  const keepImages = usePref('keepBillImages')
  const [state, setState] = useState<ScanState>({ step: 'choose' })
  const [error, setError] = useState<string | undefined>(undefined)
  const [showText, setShowText] = useState(false)
  // The image is written before the user decides; delete it unless it ends up attached.
  const unusedImage = useRef<string | undefined>(undefined)
  useEffect(
    () => () => {
      if (unusedImage.current !== undefined) removeFile(unusedImage.current)
    },
    [],
  )

  const discardImage = () => {
    if (unusedImage.current !== undefined) removeFile(unusedImage.current)
    unusedImage.current = undefined
  }

  const run = async (label: string, read: (imagePath: string) => Promise<ScanResult | undefined>) => {
    setError(undefined)
    discardImage()
    const imagePath = receiptPathForNow()
    setState({ step: 'reading', label })
    try {
      const scan = await read(imagePath)
      if (scan === undefined) {
        setState({ step: 'choose' })
        return
      }
      unusedImage.current = scan.imagePath
      const fields = parseBill(scan.lines)
      setShowText(false)
      setState({ step: 'result', scan, fields })
      haptic.success()
      const image = await ImageFactory.loadFromFileAsync(scan.imagePath).catch(() => undefined)
      if (image !== undefined) setState((current) => (current.step === 'result' && current.scan === scan ? { ...current, image } : current))
    } catch (problem) {
      setState({ step: 'choose' })
      setError(errorMessage(problem))
      haptic.error()
    }
  }

  const useDetails = (fields: BillFields, scan: ScanResult) => {
    const attach = keepImages
    const receiptPath = attach ? toStoredPath(scan.imagePath) : undefined
    if (attach) unusedImage.current = undefined
    else discardImage()
    const notes = [fields.dueDate !== undefined ? `Due ${longDate(fields.dueDate)}` : '', fields.gstin !== undefined ? `GSTIN ${fields.gstin}` : ''].filter((part) => part.length > 0)
    // Item names ("Paneer Tikka", "Diesel") often say more about the category than the shop name.
    const suggestion = suggestCategoryFor({ merchant: fields.merchant ?? '', note: fields.lineItems.map((item) => item.description).join(' '), type: 'expense', source: 'ocr' })
    setState({ step: 'choose' })
    navigation.navigate('AddTransaction', {
      prefill: {
        type: 'expense',
        categoryId: suggestion?.categoryId,
        amount: fields.total,
        merchant: fields.merchant,
        occurredAt: fields.billDate,
        note: notes.join(' · '),
        receiptPath,
        source: 'ocr',
        externalRef: fields.invoiceNumber,
      },
    })
  }

  if (state.step === 'reading') {
    return (
      <DetailScreen>
        <Stack gap={space.lg} layout={{ alignItems: 'center', paddingVertical: space.huge }}>
          <View layout={{ width: 72, height: 72, alignItems: 'center', justifyContent: 'center' }} style={{ background: palette.accentSoft, cornerRadius: 24, cornerCurve: 'continuous' }}>
            <Icon name="scan-text" size={32} color={palette.accent} />
          </View>
          <Txt variant="title3">{state.label}</Txt>
          <Txt variant="footnote" tone="secondary" align="center" layout={{ maxWidth: 280 }}>
            Text recognition runs on this device. Nothing is uploaded.
          </Txt>
        </Stack>
      </DetailScreen>
    )
  }

  if (state.step === 'result') {
    const { fields, scan, image } = state
    const duplicate =
      fields.total === undefined ? undefined : findLikelyDuplicate({ amount: fields.total, type: 'expense', occurredAt: fields.billDate ?? Date.now(), merchant: fields.merchant ?? '', externalRef: fields.invoiceNumber ?? null })
    return (
      <View layout={{ flex: 1 }}>
        <DetailScreen key="result" bottomInset={120}>
          <Surface tone="sunken" padding={0} layout={{ overflow: 'hidden', height: 260 }}>
            {image !== undefined ? (
              <Image image={image} resizeMode="contain" layout={{ flex: 1, margin: space.sm }} />
            ) : (
              <View layout={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="receipt" size={32} color={palette.textTertiary} />
              </View>
            )}
            <View layout={{ position: 'absolute', left: space.md, bottom: space.md }}>
              <Badge label={scan.pageCount > 1 ? `${scan.pageCount} pages read` : `${scan.lines.length} lines read`} tone="neutral" icon="scan-text" />
            </View>
          </Surface>

          {fields.total === undefined && <Notice icon="circle-alert" tone="warning" title="No total found" message="Daybook couldn’t tell which number is the total. You can type it on the next screen." />}
          {duplicate !== undefined && (
            <Notice icon="copy" tone="warning" title="This may already be recorded" message={`${duplicate.merchant || 'A transaction'} for ${formatMoney(duplicate.amount)} on ${shortDate(duplicate.occurredAt)} looks the same. Check before saving.`} />
          )}

          <Group title="What Daybook found" footer={fields.totalReason !== undefined ? `Total: ${fields.totalReason}.` : 'Check every field. Printed bills vary and recognition is not perfect.'}>
            <ListRow icon="indian-rupee" title="Total" value={fields.total === undefined ? 'Not found' : formatMoney(fields.total, { decimals: 'always' })} valueTone={fields.total === undefined ? 'warning' : 'primary'} />
            <ListRow icon="building-2" title="Merchant" value={fields.merchant ?? 'Not found'} valueTone={fields.merchant === undefined ? 'tertiary' : 'primary'} />
            <ListRow icon="calendar" title="Bill date" value={fields.billDate === undefined ? 'Not found – today' : longDate(fields.billDate)} valueTone={fields.billDate === undefined ? 'tertiary' : 'primary'} />
            {fields.dueDate !== undefined && <ListRow icon="calendar-clock" title="Due date" value={longDate(fields.dueDate)} />}
            {fields.invoiceNumber !== undefined && <ListRow icon="file-text" title="Bill number" value={fields.invoiceNumber} />}
            {fields.tax !== undefined && <ListRow icon="percent" title="Tax (GST)" value={formatMoney(fields.tax, { decimals: 'always' })} />}
            {fields.gstin !== undefined && <ListRow icon="landmark" title="GSTIN" value={fields.gstin} />}
          </Group>

          {fields.lineItems.length > 0 && (
            <Group title={`Items (${fields.lineItems.length})`}>
              {fields.lineItems.slice(0, 12).map((item, index) => (
                <ListRow key={index} title={item.description} value={formatMoney(item.amount, { decimals: 'always' })} />
              ))}
            </Group>
          )}

          <Stack gap={space.sm}>
            <Pressable onPress={() => setShowText(!showText)} layout={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs }}>
              <Icon name={showText ? 'chevron-up' : 'chevron-down'} size={16} color={palette.textSecondary} />
              <Txt variant="subhead" tone="secondary">
                {showText ? 'Hide recognised text' : 'Show recognised text'}
              </Txt>
            </Pressable>
            {showText && (
              <Surface tone="sunken">
                <Txt variant="footnote" tone="secondary">
                  {scan.lines.length > 0 ? scan.lines.join('\n') : 'No text was recognised.'}
                </Txt>
              </Surface>
            )}
          </Stack>
          <Txt variant="footnote" tone="tertiary">
            {keepImages ? 'The bill image will be attached to the transaction and kept on this device.' : 'The bill image will be discarded. You can keep bill images in Settings › Privacy.'}
          </Txt>
        </DetailScreen>
        <BottomBar>
          <Button
            title="Scan again"
            variant="secondary"
            onPress={() => {
              discardImage()
              setState({ step: 'choose' })
            }}
          />
          <Button title="Use these details" icon="check" fill onPress={() => useDetails(fields, scan)} />
        </BottomBar>
      </View>
    )
  }

  const cameraAvailable = TextScanner.isCameraScanAvailable
  return (
    <DetailScreen key="choose">
      <Stack gap={space.sm} layout={{ alignItems: 'center', paddingTop: space.lg }}>
        <View layout={{ width: 72, height: 72, alignItems: 'center', justifyContent: 'center' }} style={{ background: palette.accentSoft, cornerRadius: 24, cornerCurve: 'continuous' }}>
          <Icon name="receipt" size={32} color={palette.accent} />
        </View>
        <Txt variant="title2" align="center">
          Scan a bill or receipt
        </Txt>
        <Txt variant="footnote" tone="secondary" align="center" layout={{ maxWidth: 320 }}>
          Daybook reads the total, merchant, date and bill number on this device, then lets you check everything before saving.
        </Txt>
      </Stack>
      {error !== undefined && <Notice icon="circle-alert" tone="negative" title="Couldn’t read that" message={error} />}
      <Group>
        <ListRow
          icon="camera"
          title="Use the camera"
          subtitle={cameraAvailable ? 'Finds the page edges and straightens it' : Platform.OS === 'ios' ? 'Needs a device with a camera. The simulator has none.' : 'Needs Google Play services with a camera'}
          onPress={cameraAvailable ? () => void run('Reading the bill…', (path) => TextScanner.scanWithCamera(path)) : undefined}
          chevron={cameraAvailable}
        />
        <ListRow icon="image" title="Choose a photo" subtitle="A picture of a bill from your gallery" onPress={() => void run('Reading the photo…', (path) => TextScanner.pickImage(path))} />
        <ListRow
          icon="file-text"
          title="Choose a PDF or image file"
          subtitle="E-bills and invoices. The first 5 pages are read."
          onPress={() =>
            void run('Reading the file…', async (path) => {
              const file = await pickDocument(['application/pdf', 'image/*'])
              return file === undefined ? undefined : TextScanner.recognizeFile(file, path)
            })
          }
        />
      </Group>
      <Notice icon="shield-check" message="Recognition uses Apple Vision on iPhone and Google ML Kit on Android, both on the device. Handwriting and faded thermal paper may not read well." />
    </DetailScreen>
  )
}

// Voice entry ------------------------------------------------------------------------------------

const voiceLocale = 'en-IN'
const voiceExamples = ['Spent 450 on Swiggy', 'Paid electricity bill 1,200 yesterday', 'Got salary 85,000', 'Uber 230 by card']

type VoiceState = { step: 'idle' } | { step: 'listening'; partial: string } | { step: 'denied' }

export function VoiceScreen() {
  const navigation = useAppNavigation()
  const palette = usePalette()
  const accounts = useMemo(() => listAccounts(), [])
  const [text, setText] = useState('')
  const [voice, setVoice] = useState<VoiceState>({ step: 'idle' })
  const [error, setError] = useState<string | undefined>(undefined)
  const input = useRef<TextInputRef | null>(null)
  const speechAvailable = useMemo(() => SpeechRecognizer.isAvailable(voiceLocale), [])
  const onDevice = useMemo(() => speechAvailable && SpeechRecognizer.isOnDevice(voiceLocale), [speechAvailable])
  useEffect(() => () => SpeechRecognizer.stop(), [])

  const result = useMemo(() => (text.trim().length === 0 ? undefined : parsePhrase(text, Date.now(), accounts)), [text, accounts])

  const replaceText = (value: string) => {
    setText(value)
    input.current?.setText(value)
  }

  const listen = async () => {
    setError(undefined)
    try {
      let permission = await SpeechRecognizer.permissionState()
      if (permission === PermissionState.NotDetermined) permission = (await SpeechRecognizer.requestPermission()) ? PermissionState.Granted : PermissionState.Denied
      if (permission !== PermissionState.Granted) {
        setVoice({ step: 'denied' })
        return
      }
      setVoice({ step: 'listening', partial: '' })
      haptic.medium()
      const final = await SpeechRecognizer.listen(voiceLocale, (partial) => setVoice({ step: 'listening', partial }))
      setVoice({ step: 'idle' })
      if (final.trim().length > 0) replaceText(final.trim())
      else setError('Didn’t catch anything. Try again a little closer to the microphone, or type it.')
    } catch (problem) {
      setVoice({ step: 'idle' })
      setError(errorMessage(problem))
    }
  }

  const stop = () => SpeechRecognizer.stop()

  const editEntry = (entry: PhraseEntry) => {
    navigation.navigate('AddTransaction', {
      prefill: {
        type: entry.type,
        amount: entry.amount,
        merchant: entry.merchant,
        note: entry.note,
        categoryId: entry.categoryId,
        accountId: entry.accountId,
        occurredAt: entry.occurredAt,
        paymentMethod: entry.paymentMethod,
        source: 'voice',
      },
    })
  }

  const saveEntry = (entry: PhraseEntry) => {
    const accountId = entry.accountId ?? accounts[0]?.id
    if (entry.amount === undefined || accountId === undefined) {
      editEntry(entry)
      return
    }
    try {
      const categoryId = entry.type === 'transfer' ? null : (entry.categoryId ?? suggestCategoryFor({ merchant: entry.merchant, note: entry.note, type: entry.type, source: 'voice' })?.categoryId ?? null)
      const created = createTransaction({
        type: entry.type === 'transfer' ? 'expense' : entry.type,
        amount: entry.amount,
        categoryId,
        accountId,
        toAccountId: null,
        occurredAt: entry.occurredAt,
        merchant: entry.merchant,
        note: entry.note,
        tags: [],
        paymentMethod: entry.paymentMethod ?? 'upi',
        source: 'voice',
        status: 'confirmed',
        reimbursable: false,
        receiptPath: null,
        externalRef: null,
      })
      haptic.success()
      showToast({
        message: `Saved ${formatMoney(entry.amount)}${entry.merchant.length > 0 ? ` · ${entry.merchant}` : ''}`,
        icon: 'circle-check',
        action: { label: 'Undo', onPress: () => deleteTransactions([created.id]) },
      })
      replaceText('')
    } catch (problem) {
      setError(errorMessage(problem))
    }
  }

  const listening = voice.step === 'listening'
  return (
    <View layout={{ flex: 1 }}>
      <DetailScreen>
        <Stack gap={space.lg} layout={{ alignItems: 'center', paddingTop: space.md }}>
          <Pressable
            onPress={listening ? stop : speechAvailable ? () => void listen() : undefined}
            pressedScale={0.94}
            haptic={false}
            layout={{ width: 96, height: 96, alignItems: 'center', justifyContent: 'center' }}
            style={{ background: listening ? palette.negative : speechAvailable ? palette.accent : palette.surfaceRaised, cornerRadius: 48, opacity: speechAvailable ? 1 : 0.5 }}
          >
            <Icon name={listening ? 'square' : 'mic'} size={36} color={listening || speechAvailable ? palette.textOnAccent : palette.textTertiary} />
          </Pressable>
          <Txt variant="headline" align="center">
            {listening ? 'Listening… tap to stop' : speechAvailable ? 'Tap and say what you spent' : 'Speech recognition isn’t available'}
          </Txt>
          {listening && (
            <Txt variant="body" tone="secondary" align="center" layout={{ minHeight: 24, maxWidth: 320 }}>
              {voice.partial.length > 0 ? `“${voice.partial}”` : ' '}
            </Txt>
          )}
          {speechAvailable && <Badge label={onDevice ? 'Speech stays on this device' : Platform.OS === 'ios' ? 'Speech is sent to Apple to transcribe' : 'Speech may be sent to Google to transcribe'} tone={onDevice ? 'positive' : 'warning'} icon={onDevice ? 'shield-check' : 'cloud-off'} />}
        </Stack>

        {voice.step === 'denied' && (
          <Notice
            icon="mic"
            tone="warning"
            title="Microphone or speech access is off"
            message={Platform.OS === 'ios' ? 'Turn on Microphone and Speech Recognition for Daybook in the Settings app, or type below.' : 'Allow the microphone for Daybook in system settings, or type below.'}
          />
        )}
        {error !== undefined && <Notice icon="circle-alert" tone="negative" message={error} />}

        <Stack gap={space.sm}>
          <Txt variant="caption" tone="secondary">
            {speechAvailable ? 'OR TYPE IT' : 'TYPE IT'}
          </Txt>
          <TextInput
            ref={input}
            multiline
            defaultValue=""
            placeholder="e.g. Paid 1,200 for electricity yesterday by UPI"
            onTextChanged={(change) => setText(change.text)}
            layout={{ height: 88, paddingHorizontal: space.md, paddingVertical: space.sm }}
            style={{ background: palette.surface, cornerRadius: radius.md }}
          />
          {text.length === 0 && (
            <Row gap={space.xs} layout={{ flexWrap: 'wrap' }}>
              {voiceExamples.map((example) => (
                <Chip key={example} label={example} onPress={() => replaceText(example)} />
              ))}
            </Row>
          )}
        </Stack>

        {result?.kind === 'entry' && <PhrasePreview entry={result.entry} accounts={accounts} onSave={() => saveEntry(result.entry)} onEdit={() => editEntry(result.entry)} />}
        {result?.kind === 'question' && (
          <Surface layout={{ gap: space.md }}>
            <Row gap={space.md}>
              <Icon name="bot" size={20} color={palette.accent} />
              <Txt variant="subhead" layout={{ flex: 1 }}>
                That sounds like a question about your money.
              </Txt>
            </Row>
            <Button
              title="Ask the assistant"
              variant="tonal"
              icon="send"
              onPress={() => {
                // Tabs are a nested navigator, so name it; this also pops back down to the tabs.
                navigation.navigate('Tabs', { screen: 'Assistant', params: { prompt: result.text } })
              }}
            />
          </Surface>
        )}
        {result?.kind === 'unknown' && <Notice icon="circle-alert" tone="warning" message="Daybook couldn’t find an amount in that. Try something like “spent 300 on groceries”." />}
      </DetailScreen>
      <ToastHost bottomOffset={40} />
    </View>
  )
}

function PhrasePreview({ entry, accounts, onSave, onEdit }: { entry: PhraseEntry; accounts: { id: string; name: string }[]; onSave: () => void; onEdit: () => void }) {
  const palette = usePalette()
  const suggestion = entry.categoryId === undefined && entry.type !== 'transfer' ? suggestCategoryFor({ merchant: entry.merchant, note: entry.note, type: entry.type, source: 'voice' }) : undefined
  const category = getCategory(entry.categoryId ?? suggestion?.categoryId ?? null)
  const account = accounts.find((item) => item.id === (entry.accountId ?? accounts[0]?.id))
  const amountColor = entry.type === 'income' ? palette.positive : palette.textPrimary
  return (
    <Stack gap={space.md}>
      <Surface layout={{ gap: space.md }}>
        <Row justify="space-between">
          <Badge label={entry.type === 'income' ? 'Income' : entry.type === 'transfer' ? 'Transfer' : 'Expense'} tone={entry.type === 'income' ? 'positive' : 'neutral'} />
          <Txt variant="caption" tone="tertiary">
            Check before saving
          </Txt>
        </Row>
        <Txt variant="title1" color={amountColor} tabular>
          {entry.amount === undefined ? 'Amount?' : formatMoney(entry.amount, { signed: entry.type === 'income' })}
        </Txt>
        <Stack gap={space.xs}>
          <PreviewLine icon="building-2" label={entry.merchant.length > 0 ? entry.merchant : 'No merchant'} muted={entry.merchant.length === 0} />
          <PreviewLine icon="tag" label={category === undefined ? 'Uncategorised' : `${category.name}${entry.categoryReason !== undefined ? ` · ${entry.categoryReason}` : suggestion !== undefined ? ` · ${suggestion.reason}` : ''}`} muted={category === undefined} />
          <PreviewLine icon="calendar" label={entry.dateMentioned ? longDate(entry.occurredAt) : `Today (no date mentioned)`} />
          <PreviewLine icon="wallet" label={`${account?.name ?? 'No account'}${entry.paymentMethod !== undefined ? ` · ${paymentMethodLabels[entry.paymentMethod]}` : ''}`} />
          {entry.note.length > 0 && <PreviewLine icon="pencil" label={entry.note} />}
        </Stack>
      </Surface>
      {entry.type === 'transfer' && <Notice icon="info" message="Transfers need a destination account. Use “Edit details” to choose it." />}
      <Row gap={space.sm}>
        <Button title="Edit details" variant="secondary" icon="pencil" fill onPress={onEdit} />
        <Button title={entry.amount === undefined ? 'Add amount' : 'Save'} icon="check" fill onPress={entry.type === 'transfer' || entry.amount === undefined ? onEdit : onSave} />
      </Row>
    </Stack>
  )
}

/** A one-line preview row. Pass `wrap` for explanatory sentences that must be read in full. */
function PreviewLine({ icon, label, muted = false, wrap = false }: { icon: IconName; label: string; muted?: boolean; wrap?: boolean }) {
  const palette = usePalette()
  return (
    <Row gap={space.sm} layout={wrap ? { alignItems: 'flex-start' } : undefined}>
      <Icon name={icon} size={15} color={palette.textTertiary} layout={wrap ? { marginTop: 2 } : undefined} />
      <Txt variant="subhead" tone={muted ? 'tertiary' : 'secondary'} lines={wrap ? undefined : 1} layout={{ flex: 1 }}>
        {label}
      </Txt>
    </Row>
  )
}

// SMS detection ----------------------------------------------------------------------------------


export function SmsInboxScreen() {
  const navigation = useAppNavigation()
  const palette = usePalette()
  const enabled = usePref('smsDetection')
  const lastScan = usePref('smsLastScan')
  const [permission, setPermission] = useState<PermissionState | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [summary, setSummary] = useState<SmsScanSummary | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const transactionsVersion = useTablesVersion(['transactions'])
  const pending = useMemo(() => pendingSmsCount(), [transactionsVersion])
  const supported = SmsInbox.isSupported

  useEffect(() => {
    if (supported) void SmsInbox.permissionState().then(setPermission)
  }, [supported])

  const scan = async () => {
    setBusy(true)
    setError(undefined)
    try {
      setSummary(await scanSmsInbox())
      haptic.success()
    } catch (problem) {
      setError(errorMessage(problem))
      haptic.error()
    } finally {
      setBusy(false)
    }
  }

  const enable = async () => {
    setError(undefined)
    const granted = permission === PermissionState.Granted || (await SmsInbox.requestPermission())
    setPermission(granted ? PermissionState.Granted : PermissionState.Denied)
    if (!granted) return
    setPref('smsDetection', true)
    await scan()
  }

  const disable = () => {
    setPref('smsDetection', false)
    setSummary(undefined)
  }

  const clearPending = () => {
    const removed = deletePendingSmsTransactions()
    showToast({ message: removed === 1 ? 'Deleted 1 detected entry' : `Deleted ${removed} detected entries`, icon: 'trash-2' })
  }

  return (
    <View layout={{ flex: 1 }}>
      <DetailScreen>
        <Stack gap={space.sm} layout={{ alignItems: 'center', paddingTop: space.lg }}>
          <View layout={{ width: 72, height: 72, alignItems: 'center', justifyContent: 'center' }} style={{ background: palette.accentSoft, cornerRadius: 24, cornerCurve: 'continuous' }}>
            <Icon name="message-square-text" size={32} color={palette.accent} />
          </View>
          <Txt variant="title2" align="center">
            Bank SMS detection
          </Txt>
          <Txt variant="footnote" tone="secondary" align="center" layout={{ maxWidth: 320 }}>
            Banks and UPI apps text you after each payment. Daybook can turn those alerts into entries you review and confirm.
          </Txt>
        </Stack>

        {!supported ? (
          <>
            <Notice
              icon="info"
              title="iPhone doesn’t allow this"
              message="iOS does not let any app read your text messages. This is an Apple rule, not a Daybook setting, so automatic SMS detection is only available on Android."
            />
            <Group title="Other ways to add transactions quickly">
              <ListRow icon="message-square-text" title="Paste a bank SMS" subtitle="Copy an alert from Messages; Daybook reads it here" onPress={() => navigation.navigate('SmsPaste')} />
              <ListRow icon="scan-text" title="Scan a bill" subtitle="Camera, photo or PDF" onPress={() => navigation.navigate('Scan')} />
              <ListRow icon="mic" title="Voice entry" subtitle="Say “spent 450 on Swiggy”" onPress={() => navigation.navigate('Voice')} />
              <ListRow icon="file-up" title="Import a bank statement" subtitle="CSV from your bank’s app or website" onPress={() => navigation.navigate('ImportData')} />
            </Group>
          </>
        ) : (
          <>
            {enabled && permission === PermissionState.Granted ? (
              <Group title="Detection" footer={lastScan > 0 ? `Last checked messages up to ${longDate(lastScan)}.` : undefined}>
                <ListRow icon="circle-check" title="On" subtitle="Checks for new bank alerts each time you open Daybook" trailing={<Switch value onChange={disable} />} />
                <ListRow icon="refresh-cw" title={busy ? 'Scanning…' : 'Scan messages now'} onPress={busy ? undefined : () => void scan()} />
              </Group>
            ) : (
              <Surface layout={{ gap: space.md }}>
                <Txt variant="headline">Before you turn it on</Txt>
                <Stack gap={space.sm}>
                  <PreviewLine icon="shield-check" label="Messages are read and parsed on this phone only." wrap />
                  <PreviewLine icon="eye-off" label="Only senders that look like banks or wallets are parsed." wrap />
                  <PreviewLine icon="database" label="Message text is never saved, only the amount and details." wrap />
                  <PreviewLine icon="list-checks" label="Every detected entry waits for your confirmation." wrap />
                </Stack>
                {permission === PermissionState.Denied && (
                  <Txt variant="footnote" tone="warning">
                    SMS permission was refused. If Android no longer asks, allow it for Daybook in system settings › Apps › Daybook › Permissions.
                  </Txt>
                )}
                <Button title="Allow SMS access" icon="message-square-text" onPress={() => void enable()} />
              </Surface>
            )}
            {!enabled && permission === PermissionState.Granted && <Txt variant="footnote" tone="tertiary">Detection is off. Android still lists the permission until you remove it in system settings.</Txt>}
            <Group>
              <ListRow icon="message-square-text" title="Paste a message instead" subtitle="Read one alert without giving SMS access" onPress={() => navigation.navigate('SmsPaste')} />
            </Group>
          </>
        )}

        {error !== undefined && <Notice icon="circle-alert" tone="negative" message={error} />}
        {summary !== undefined && <ScanSummaryCard summary={summary} onReview={() => navigation.navigate('Review')} />}

        {pending > 0 && (
          <Group title="Detected, waiting for review">
            <ListRow icon="list-checks" title="Review detected entries" value={String(pending)} valueTone="warning" onPress={() => navigation.navigate('Review')} />
            <ListRow icon="trash-2" title="Delete unconfirmed SMS entries" destructive onPress={clearPending} />
          </Group>
        )}
      </DetailScreen>
      <ToastHost bottomOffset={40} />
    </View>
  )
}

function ScanSummaryCard({ summary, onReview }: { summary: SmsScanSummary; onReview: () => void }) {
  const lines: { label: string; value: number }[] = [
    { label: 'New entries to review', value: summary.added },
    { label: 'Already recorded', value: summary.duplicates },
    { label: 'Moves between your own accounts', value: summary.transfers },
    { label: 'Failed or declined payments', value: summary.failed },
    { label: 'Not transactions (OTPs, offers, reminders)', value: summary.ignored },
    { label: 'Personal messages skipped', value: summary.personal },
  ].filter((line) => line.value > 0)
  return (
    <Surface layout={{ gap: space.md }}>
      <Row justify="space-between">
        <Txt variant="headline">{summary.read === 1 ? 'Read 1 message' : `Read ${summary.read} messages`}</Txt>
        {summary.added > 0 && <Badge label={`${summary.added} new`} tone="positive" />}
      </Row>
      {lines.length === 0 ? (
        <Txt variant="footnote" tone="secondary">
          Nothing new since the last scan.
        </Txt>
      ) : (
        <Stack gap={space.xs}>
          {lines.map((line) => (
            <Row key={line.label} justify="space-between">
              <Txt variant="subhead" tone="secondary">
                {line.label}
              </Txt>
              <Txt variant="subhead" tabular>
                {line.value}
              </Txt>
            </Row>
          ))}
        </Stack>
      )}
      {summary.added > 0 && <Button title="Review now" variant="tonal" onPress={onReview} />}
    </Surface>
  )
}

/** Reads one pasted alert. The field sits at the top so the keyboard never covers it. */
export function SmsPasteScreen() {
  const navigation = useAppNavigation()
  const palette = usePalette()
  const [text, setText] = useState('')
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState<string | undefined>(undefined)
  const parsed = useMemo(() => (text.trim().length < 10 ? undefined : parseBankSms('', text, Date.now())), [text])

  const add = async () => {
    setError(undefined)
    try {
      const result = await importSmsMessages([{ sender: '', body: text, receivedAt: Date.now() }], false)
      if (result.added > 0) {
        haptic.success()
        showToast({ message: 'Added for review', icon: 'list-checks', action: { label: 'Review', onPress: () => navigation.navigate('Review') } })
        setText('')
        setRevision((value) => value + 1)
      } else if (result.duplicates > 0) setError('This payment is already in Daybook, so nothing was added.')
      else setError('That message doesn’t describe a completed payment.')
    } catch (problem) {
      setError(errorMessage(problem))
    }
  }

  return (
    <View layout={{ flex: 1 }}>
      <DetailScreen>
        <Stack gap={space.sm}>
          <TextInput
            key={revision}
            multiline
            defaultValue=""
            placeholder="Paste a bank, card or UPI alert, e.g. “Rs 450.00 debited from A/c XX1234 to VPA swiggy@icici on 08-12-26”"
            onTextChanged={(change) => setText(change.text)}
            layout={{ height: 120, paddingHorizontal: space.md, paddingVertical: space.sm }}
            style={{ background: palette.surface, cornerRadius: radius.md }}
          />
          <Txt variant="footnote" tone="tertiary">
            Read on this device. The message text isn’t saved, only the payment details.
          </Txt>
        </Stack>
        {parsed !== undefined && !parsed.ok && <Notice icon="circle-alert" tone="warning" message={`Not a payment alert: ${parsed.reason.toLowerCase()}.`} />}
        {parsed?.ok === true && (
          <Surface layout={{ gap: space.md }}>
            <Row justify="space-between">
              <Badge label={parsed.value.status === 'failed' ? 'Failed payment' : parsed.value.status === 'refund' ? 'Refund' : parsed.value.direction === 'credit' ? 'Money in' : 'Money out'} tone={parsed.value.status === 'failed' ? 'negative' : parsed.value.direction === 'credit' ? 'positive' : 'neutral'} />
              <Txt variant="caption" tone="tertiary">
                {parsed.value.bank.length > 0 ? parsed.value.bank : 'Bank not named'}
              </Txt>
            </Row>
            <Txt variant="title1" tabular color={parsed.value.direction === 'credit' ? palette.positive : palette.textPrimary}>
              {formatMoney(parsed.value.amount, { signed: parsed.value.direction === 'credit' })}
            </Txt>
            <Stack gap={space.xs}>
              <PreviewLine icon="building-2" label={parsed.value.merchant.length > 0 ? parsed.value.merchant : 'No merchant in the message'} muted={parsed.value.merchant.length === 0} />
              <PreviewLine icon="calendar" label={longDate(parsed.value.occurredAt)} />
              <PreviewLine icon="wallet" label={`${paymentMethodLabels[parsed.value.paymentMethod]}${parsed.value.accountLast4.length > 0 ? ` · ••${parsed.value.accountLast4}` : ''}`} />
              {parsed.value.reference.length > 0 && <PreviewLine icon="link" label={`Ref ${parsed.value.reference}`} />}
              {parsed.value.balance !== undefined && <PreviewLine icon="landmark" label={`Balance after: ${formatMoney(parsed.value.balance)}`} />}
            </Stack>
            {parsed.value.status === 'failed' ? (
              <Txt variant="footnote" tone="secondary">
                No money moved, so there is nothing to record.
              </Txt>
            ) : (
              <Button title="Add for review" icon="plus" onPress={() => void add()} />
            )}
          </Surface>
        )}
        {error !== undefined && <Notice icon="circle-alert" tone="negative" message={error} />}
      </DetailScreen>
      <ToastHost bottomOffset={40} />
    </View>
  )
}
