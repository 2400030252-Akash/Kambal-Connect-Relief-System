import type { Allocation, InventoryItem, Shelter, State, Volunteer } from '../types/domain'
import { categories } from '../types/domain'
import { pct } from '../utils/format'

export const need = (s: Shelter) => Math.max(0, s.residents - s.blankets)
export const free = (i: InventoryItem) => i.onHand - i.reserved
export const ready = (v: Volunteer) => v.status === 'Available' || v.status === 'Delivered'
export const committed = (a: Allocation) => a.status === 'Assigned' || a.status === 'In Transit'
export const sum = <T>(rows: T[], value: (r: T) => number) => rows.reduce((n, r) => n + value(r), 0)

export function analytics(s: State) {
  const demand = sum(s.shelters, need)
  const available = sum(
    s.inventory.filter((i) => i.category === 'Blankets'),
    free,
  )
  const active = s.allocations.filter(committed)
  const inProgress = sum(active, (a) => a.quantity)
  const gap = Math.max(0, demand - available - inProgress)
  const critical = s.shelters
    .filter((h) => h.priority === 'Critical' && need(h) > 0)
    .sort((a, b) => need(b) - need(a))
  const delivered = s.allocations.filter((a) => a.status === 'Delivered')
  const covered = sum(delivered, (a) => a.quantity)
  const stock = sum(s.inventory, (i) => i.onHand)
  const reserved = sum(s.inventory, (i) => i.reserved)
  const distributed = sum(s.inventory, (i) => i.delivered)
  const pending = s.allocations.filter((a) => a.status === 'Planned')
  const byCategory = categories.map((category) => {
    const items = s.inventory.filter((i) => i.category === category)
    const remaining = sum(items, free)
    const requested =
      category === 'Blankets'
        ? demand - inProgress
        : sum(
            s.requests.filter((r) => r.status === 'Open'),
            (r) => r.items.find((i) => i.category === category)?.quantity ?? 0,
          )
    return {
      category,
      remaining,
      total: sum(items, (i) => i.onHand),
      requested,
      shortage: Math.max(0, requested - remaining),
    }
  })
  return {
    demand,
    available,
    gap,
    critical,
    inProgress,
    active,
    delivered,
    covered,
    stock,
    reserved,
    distributed,
    pending,
    byCategory,
    readyCount: s.volunteers.filter(ready).length,
    participation: new Set(
      s.deliveries.filter((d) => d.status !== 'Cancelled').map((d) => d.volunteerId),
    ).size,
    reached: new Set(delivered.map((a) => a.shelterId)).size,
    completion: pct(delivered.length, s.allocations.length),
    utilization: pct(distributed, stock + distributed),
  }
}
export type Metrics = ReturnType<typeof analytics>
