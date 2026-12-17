import type { State, Allocation } from '../types/domain'
import { now } from '../utils/format'
import { committed, free, need, sum } from './analytics'
import { find, log } from './common'
export interface AllocationService {
  preview(state: State): Allocation[]
  override(state: State, id: string, quantity: number, inventoryId: string): void
}
export function limit(s: State, a: Allocation, source = a.inventoryId) {
  const reservedForShelter = sum(
    s.allocations.filter((x) => x.shelterId === a.shelterId && committed(x)),
    (x) => x.quantity,
  )
  return Math.min(
    need(find(s.shelters, a.shelterId)) - reservedForShelter,
    free(find(s.inventory, source)),
  )
}
export const sampleAllocation: AllocationService = {
  preview: (s) => s.allocations.filter((a) => a.status !== 'Delivered'),
  override(s, id, quantity, inventoryId) {
    const a = find(s.allocations, id)
    if (a.status !== 'Planned') throw new Error('Only unclaimed allocations can be changed.')
    if (quantity < 1 || quantity > limit(s, a, inventoryId))
      throw new Error('Quantity exceeds shelter need or available stock.')
    Object.assign(a, { quantity, inventoryId, updatedAt: now() })
    log(
      s,
      'Allocation',
      find(s.shelters, a.shelterId).name +
        ' · sample allocation changed to ' +
        quantity +
        ' blankets',
    )
  },
}
