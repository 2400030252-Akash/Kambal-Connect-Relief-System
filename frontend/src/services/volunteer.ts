import type { State } from '../types/domain'
import { now, uid } from '../utils/format'
import { ready } from './analytics'
import { limit } from './allocation'
import { find, log } from './common'
import { refreshStatus } from './shelter'
export type DeliveryAction =
  | { type: 'claim'; id: string; volunteerId: string }
  | { type: 'cancel' | 'depart' | 'deliver'; id: string }
export function updateDelivery(s: State, action: DeliveryAction) {
  const a = find(s.allocations, action.id)
  const h = find(s.shelters, a.shelterId)
  const stock = find(s.inventory, a.inventoryId)
  const time = now()
  const target = a.quantity + ' blankets for ' + h.name
  if (action.type === 'claim') {
    const v = find(s.volunteers, action.volunteerId)
    if (a.status !== 'Planned' || !ready(v))
      throw new Error('This delivery or volunteer is already assigned.')
    if (v.capacity < a.quantity || limit(s, a) < a.quantity)
      throw new Error('Check capacity, remaining need and warehouse stock.')
    stock.reserved += a.quantity
    v.status = a.status = 'Assigned'
    s.deliveries.unshift({
      id: uid('DL'),
      allocationId: a.id,
      volunteerId: v.id,
      status: 'Assigned',
      updatedAt: time,
    })
    log(s, 'Delivery', v.name + ' claimed ' + target)
  } else {
    const d = s.deliveries.find(
      (d) => d.allocationId === a.id && (d.status === 'Assigned' || d.status === 'In Transit'),
    )
    if (!d) throw new Error('No active assignment.')
    const v = find(s.volunteers, d.volunteerId)
    d.updatedAt = time
    if (action.type === 'cancel') {
      stock.reserved -= a.quantity
      a.status = 'Planned'
      d.status = 'Cancelled'
      v.status = 'Available'
      log(s, 'Delivery', v.name + ' cancelled ' + target + '. Awaiting a new claim.')
    } else if (action.type === 'depart') {
      if (a.status !== 'Assigned') throw new Error('Already in transit.')
      v.status = a.status = d.status = 'In Transit'
      log(s, 'Delivery', v.name + ' left with ' + target)
    } else {
      stock.reserved -= a.quantity
      stock.onHand -= a.quantity
      stock.delivered += a.quantity
      h.blankets += a.quantity
      v.status = a.status = d.status = 'Delivered'
      log(s, 'Delivery', v.name + ' delivered ' + target)
      log(
        s,
        'Inventory',
        find(s.warehouses, stock.warehouseId).name +
          ' · ' +
          a.quantity +
          ' blankets delivered to ' +
          h.name,
      )
    }
    if (action.type !== 'depart')
      log(s, 'Inventory', a.quantity + ' reserved blankets released · ' + h.name)
  }
  if (action.type === 'claim') log(s, 'Inventory', target + ' reserved')
  a.updatedAt = stock.updatedAt = time
  refreshStatus(s, h)
}
