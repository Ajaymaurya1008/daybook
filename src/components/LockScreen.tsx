import { useEffect, useState } from 'react'
import { View } from 'nitro-ui-renderer'
import { biometryLabel, unlock } from '../services/appLock'
import { space, usePalette } from '../theme'
import { Button, Icon, Stack, Txt } from '../ui/primitives'

/** Shown in place of the app while it is locked. Asks for authentication straight away. */
export function LockScreen() {
  const palette = usePalette()
  const [message, setMessage] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const method = biometryLabel()

  const attempt = async () => {
    setBusy(true)
    setMessage(undefined)
    const outcome = await unlock()
    setBusy(false)
    if (outcome.kind === 'cancelled') setMessage('Daybook stays locked until you unlock it.')
    else if (outcome.kind === 'failed') setMessage(`Couldn’t unlock: ${outcome.message}`)
  }

  useEffect(() => {
    void attempt()
    // Prompt once when the lock appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <View layout={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xxl }} style={{ background: palette.canvas }}>
      <Stack gap={space.lg} layout={{ alignItems: 'center', maxWidth: 320 }}>
        <View layout={{ width: 72, height: 72, alignItems: 'center', justifyContent: 'center' }} style={{ background: palette.accentSoft, cornerRadius: 24, cornerCurve: 'continuous' }}>
          <Icon name="lock" size={32} color={palette.accent} />
        </View>
        <Txt variant="title2" align="center">
          Daybook is locked
        </Txt>
        <Txt variant="callout" tone="secondary" align="center">
          {message ?? `Unlock with ${method} to see your money.`}
        </Txt>
        <Button title={busy ? 'Waiting…' : `Unlock with ${method}`} icon="lock" disabled={busy} onPress={() => void attempt()} layout={{ alignSelf: 'stretch' }} />
      </Stack>
    </View>
  )
}
