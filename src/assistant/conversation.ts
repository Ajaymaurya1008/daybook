import { createStore, useStore } from '../state/store'
import { answer, categoriesForParsing, performAction, type Answer, type AssistantAction } from './engine'
import { activeProvider } from './providers'

/**
 * The conversation lives in memory only. Questions and answers are not saved to disk, so closing
 * the app forgets them; the underlying figures are always recomputed from the database.
 */
export type ActionState = { step: 'pending' } | { step: 'done'; message: string; undo?: () => void } | { step: 'cancelled' } | { step: 'undone' } | { step: 'failed'; message: string }

export interface Exchange {
  id: number
  question: string
  askedAt: number
  answer?: Answer
  error?: string
  /** State of each action card, keyed by "section.block". */
  actions: Record<string, ActionState>
}

const store = createStore<Exchange[]>([])
let nextId = 1

export function useConversation(): Exchange[] {
  return useStore(store)
}

function update(id: number, change: (exchange: Exchange) => Exchange) {
  store.set((list) => list.map((item) => (item.id === id ? change(item) : item)))
}

export async function ask(question: string): Promise<void> {
  const text = question.trim()
  if (text.length === 0) return
  const id = nextId++
  const askedAt = Date.now()
  // Newest first: the input sits at the top of the screen, so new answers appear right under it.
  store.set((list) => [{ id, question: text, askedAt, actions: {} }, ...list].slice(0, 30))
  try {
    const intent = await activeProvider().interpret(text, { now: askedAt, categories: categoriesForParsing() })
    const result = answer(intent, askedAt)
    update(id, (item) => ({ ...item, answer: result }))
  } catch (error) {
    update(id, (item) => ({ ...item, error: error instanceof Error ? error.message : String(error) }))
  }
}

export function confirmAction(exchangeId: number, key: string, action: AssistantAction): string | undefined {
  try {
    const { message, undo } = performAction(action)
    update(exchangeId, (item) => ({ ...item, actions: { ...item.actions, [key]: { step: 'done', message, undo } } }))
    return message
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    update(exchangeId, (item) => ({ ...item, actions: { ...item.actions, [key]: { step: 'failed', message } } }))
    return undefined
  }
}

export function cancelAction(exchangeId: number, key: string) {
  update(exchangeId, (item) => ({ ...item, actions: { ...item.actions, [key]: { step: 'cancelled' } } }))
}

export function undoAction(exchangeId: number, key: string) {
  const exchange = store.get().find((item) => item.id === exchangeId)
  const state = exchange?.actions[key]
  if (state?.step !== 'done' || state.undo === undefined) return
  state.undo()
  update(exchangeId, (item) => ({ ...item, actions: { ...item.actions, [key]: { step: 'undone' } } }))
}

export function clearConversation() {
  store.set([])
}
