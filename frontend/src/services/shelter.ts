import type { Shelter, State } from '../types/domain'
import { now, uid } from '../utils/format'
import { committed, need } from './analytics'
import { find, log } from './common'

export type ShelterInput = Omit<Shelter, 'id' | 'updatedAt' | 'status'> & { id?: string }
export function refreshStatus(s: State, h: Shelter) {
  h.updatedAt = now()
  h.status = !need(h)
    ? 'Supplied'
    : s.allocations.some((a) => a.shelterId === h.id && committed(a))
      ? 'In progress'
      : 'Awaiting relief'
  if (!need(h))
    for (const r of s.requests) {
      if (
        r.shelterId === h.id &&
        r.status === 'Open' &&
        r.items.every((i) => i.category === 'Blankets')
      )
        r.status = 'Fulfilled'
    }
}
export function saveShelter(s: State, data: ShelterInput) {
  const id = data.id || uid('SH')
  if (
    s.shelters.some((h) => h.id !== id && h.name.toLowerCase() === data.name.trim().toLowerCase())
  )
    throw new Error('A shelter with this name already exists.')
  const h: Shelter = { ...data, id, status: 'Awaiting relief', updatedAt: now() }
  if (data.id) Object.assign(find(s.shelters, id), h)
  else s.shelters.unshift(h)
  refreshStatus(s, find(s.shelters, id))
  log(s, 'Shelter', h.name + (data.id ? ' updated' : ' added to the network'))
}
