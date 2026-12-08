import { AppLifecycle } from 'app-device'

type Listener = (foreground: boolean) => void

const listeners = new Set<Listener>()
let installed = false

/**
 * Subscribes to the app moving to the background (`false`) and back (`true`). The native module holds
 * a single listener, so every feature that cares goes through this fan-out.
 */
export function onAppForegroundChange(listener: Listener): () => void {
  if (!installed) {
    installed = true
    AppLifecycle.setListener((foreground) => {
      for (const item of listeners) item(foreground)
    })
  }
  listeners.add(listener)
  return () => listeners.delete(listener)
}
