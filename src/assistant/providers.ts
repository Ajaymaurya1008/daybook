import { parseIntent, type Intent, type IntentContext } from './intent'

/**
 * Who reads the question. A provider only turns words into an {@link Intent}; the numbers in an
 * answer are always computed locally by `engine.ts`, whichever provider understood the question.
 *
 * Only the rule-based provider ships in this build. The other two are listed so the settings can say
 * plainly why they are off, and so a real one can be added without touching the engine or the UI.
 */
export interface UnderstandingProvider {
  id: 'rules' | 'on-device-model' | 'cloud'
  name: string
  /** Whether the question (and anything sent with it) leaves the phone. */
  sendsDataOffDevice: boolean
  available: boolean
  unavailableReason?: string
  interpret(text: string, context: IntentContext): Promise<Intent>
}

export const ruleProvider: UnderstandingProvider = {
  id: 'rules',
  name: 'Built-in language rules',
  sendsDataOffDevice: false,
  available: true,
  interpret: async (text, context) => parseIntent(text, context),
}

export const onDeviceModelProvider: UnderstandingProvider = {
  id: 'on-device-model',
  name: 'On-device language model',
  sendsDataOffDevice: false,
  available: false,
  unavailableReason: 'This build doesn’t include an on-device language model.',
  interpret: () => Promise.reject(new Error('No on-device model in this build.')),
}

export const cloudProvider: UnderstandingProvider = {
  id: 'cloud',
  name: 'Cloud model',
  sendsDataOffDevice: true,
  available: false,
  unavailableReason: 'No cloud provider is set up in this build. If one is added, it will need your permission before any question leaves the phone.',
  interpret: () => Promise.reject(new Error('No cloud provider is set up.')),
}

export const providers = [ruleProvider, onDeviceModelProvider, cloudProvider]

/** The provider used for questions: the first available one that keeps data on the phone. */
export function activeProvider(): UnderstandingProvider {
  return providers.find((provider) => provider.available && !provider.sendsDataOffDevice) ?? ruleProvider
}
