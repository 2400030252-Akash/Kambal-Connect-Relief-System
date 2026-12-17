import type { InventoryItem, State } from '../types/domain'
import { now, uid } from '../utils/format'
import { find, log } from './common'
export type StockInput = Pick<InventoryItem, 'warehouseId' | 'category' | 'onHand' | 'reserved'> & {
  id?: string
}
export function changeStock(s: State, input: StockInput) {
  const { warehouseId, category, onHand, reserved } = input
  const warehouse = find(s.warehouses, warehouseId)
  const existing = s.inventory.find((i) => i.warehouseId === warehouseId && i.category === category)
  if (input.id && input.id !== existing?.id) throw new Error('Warehouse or category changed.')
  if (onHand < 0 || reserved < 0 || reserved > onHand || (!input.id && onHand === 0))
    throw new Error('Enter valid stock and reservations.')
  const item = existing ?? {
    id: uid('ST'),
    warehouseId,
    category,
    onHand: 0,
    reserved: 0,
    delivered: 0,
    updatedAt: now(),
  }
  const before = item.onHand,
    held = item.reserved
  item.onHand = input.id ? onHand : before + onHand
  item.reserved = input.id ? reserved : held + reserved
  item.updatedAt = now()
  if (!existing) s.inventory.unshift(item)
  log(
    s,
    'Inventory',
    warehouse.name +
      ' · ' +
      category +
      ' stock ' +
      before +
      ' → ' +
      item.onHand +
      ', reserved ' +
      held +
      ' → ' +
      item.reserved,
  )
}
