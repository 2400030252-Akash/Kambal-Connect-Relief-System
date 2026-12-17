import type { ActivityEvent, State } from '../types/domain'
import { now, uid } from '../utils/format'
export function log(s: State, type: ActivityEvent['type'], message: string) {
  s.events.unshift({ id: uid('EV'), type, message, createdAt: now() })
}
export function find<T extends { id: string }>(rows: T[], id: string) {
  const row = rows.find((row) => row.id === id)
  if (!row) throw new Error('Record not found. Refresh and try again.')
  return row
}
