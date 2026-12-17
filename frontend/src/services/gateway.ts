import scenario from '../data/scenario.json'
import { stateSchema, type Settings, type State } from '../types/domain'
import { saveShelter, type ShelterInput } from './shelter'
import { changeStock, type StockInput } from './inventory'
import { addRequest, type RequestInput } from './request'
import { updateDelivery, type DeliveryAction } from './volunteer'
import { sampleAllocation } from './allocation'

export type Command =
  | { type: 'shelter'; data: ShelterInput }
  | { type: 'inventory'; data: StockInput }
  | { type: 'request'; data: RequestInput }
  | { type: 'settings'; data: Settings }
  | { type: 'override'; id: string; quantity: number; inventoryId: string }
  | DeliveryAction
  | { type: 'reset' }

export function freshState(): State {
  const offset = Date.now() - Date.parse(scenario.seededAt)
  return stateSchema.parse(
    JSON.parse(JSON.stringify(scenario), (key, value) =>
      ['seededAt', 'updatedAt', 'createdAt', 'date'].includes(key)
        ? new Date(Date.parse(value) + offset).toISOString()
        : value,
    ),
  )
}
export function transition(current: State, action: Command) {
  const s = structuredClone(current)
  switch (action.type) {
    case 'reset':
      return freshState()
    case 'shelter':
      saveShelter(s, action.data)
      break
    case 'inventory':
      changeStock(s, action.data)
      break
    case 'request':
      addRequest(s, action.data)
      break
    case 'settings':
      s.settings = action.data
      break
    case 'override':
      sampleAllocation.override(s, action.id, action.quantity, action.inventoryId)
      break
    default:
      updateDelivery(s, action)
  }
  return stateSchema.parse(s)
}

export interface Gateway {
  load(): Promise<State>
  execute(action: Command): Promise<State>
}
export const storageKey = 'kambal.connect.v1'
function persist(s: State) {
  localStorage.setItem(storageKey, JSON.stringify(s))
  return s
}
function read() {
  const raw = localStorage.getItem(storageKey)
  return raw === null ? persist(freshState()) : stateSchema.parse(JSON.parse(raw))
}
// Re-read on each action to reject stale claims within the demo. This is not an atomic lock.
export const localGateway: Gateway = {
  async load() {
    return read()
  },
  async execute(action) {
    return persist(action.type === 'reset' ? freshState() : transition(read(), action))
  },
}
