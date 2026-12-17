import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Plus,
  Warehouse,
  Package,
  LockKeyhole,
  PackageCheck,
  Truck,
  Search,
  History,
  TriangleAlert,
} from 'lucide-react'
import { useDemo } from '../hooks/useDemo'
import {
  Heading,
  Panel,
  Dialog,
  Field,
  Options,
  Num,
  Empty,
  SubmitRow,
  Metric,
} from '../components/UI'
import { categories, type InventoryItem, type Category } from '../types/domain'
import { matches, stamp } from '../utils/format'
import { free } from '../services/analytics'
import { find } from '../services/common'

function StockForm({ item, close }: { item?: InventoryItem; close: () => void }) {
  const { s, send } = useDemo()
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    if (
      await send(
        {
          type: 'inventory',
          data: {
            id: item?.id,
            warehouseId: item?.warehouseId ?? String(f.get('warehouse')),
            category: item?.category ?? (f.get('category') as Category),
            onHand: Number(f.get('onHand')),
            reserved: Number(f.get('reserved')),
          },
        },
        'Inventory updated',
      )
    )
      close()
  }
  return (
    <Dialog title={item ? 'Update stock' : 'Add inventory'} close={close}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Warehouse" wide>
          <select name="warehouse" disabled={!!item} defaultValue={item?.warehouseId}>
            {s.warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} · {w.location}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Category" wide>
          <select disabled={!!item} name="category" defaultValue={item?.category}>
            <Options values={categories} />
          </select>
        </Field>
        <Num
          name="onHand"
          label={item ? 'Stock on hand' : 'Quantity to add'}
          value={item?.onHand}
          min={item ? 0 : 1}
        />
        <Num
          name="reserved"
          label={item ? 'Reserved' : 'Reserve from addition'}
          value={item?.reserved ?? 0}
        />
        <small className="wide">
          {item
            ? 'Replace current totals. Reserved stock includes active deliveries.'
            : 'Quantities are added to any existing stock at this warehouse.'}
        </small>
        <SubmitRow label={item ? 'Save stock' : 'Add inventory'} close={close} />
      </form>
    </Dialog>
  )
}
export default function Inventory() {
  const { s, m } = useDemo()
  const [params, setParams] = useSearchParams()
  const [category, setCategory] = useState('')
  const [editing, setEditing] = useState<InventoryItem>()
  const q = params.get('q') ?? ''
  const alerts = m.byCategory.filter((i) => i.shortage)
  const rows = s.inventory.filter((i) => {
    const w = find(s.warehouses, i.warehouseId)
    return (
      (!category || category === i.category) && matches(q, i.id, w.name, w.location, i.category)
    )
  })
  const transactions = s.events.filter((e) => e.type === 'Inventory')
  return (
    <>
      <Heading
        title="Inventory Hub"
        subtitle="Warehouse supplies only · Shelter stock is tracked separately"
      >
        <button className="btn primary" onClick={() => setParams({ add: '1' })}>
          <Plus />
          Add inventory
        </button>
      </Heading>
      <div className="metrics">
        <Metric label="Total on hand" icon={Package} value={m.stock} />
        <Metric label="Reserved" icon={LockKeyhole} color="orange" value={m.reserved} />
        <Metric
          label="Ready to allocate"
          icon={PackageCheck}
          color="green"
          value={m.stock - m.reserved}
        />
        <Metric label="Delivered" icon={Truck} color="violet" value={m.distributed} />
      </div>
      {!!alerts.length && (
        <div className="warning">
          <TriangleAlert size={18} />
          {alerts.map((i) => i.category + ' · ' + i.shortage + ' short').join(' / ')}
        </div>
      )}
      <div className="toolbar">
        <label className="search-field">
          <Search />
          <input
            type="search"
            aria-label="Search stock"
            placeholder="Search items or warehouses…"
            value={q}
            onChange={(e) => setParams({ q: e.target.value }, { replace: true })}
          />
        </label>
        <select
          aria-label="Category filter"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">All categories</option>
          <Options values={categories} />
        </select>
      </div>
      <Panel title="Warehouse stock" icon={Warehouse} extra={<small>{rows.length} records</small>}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {['Item', 'Warehouse', 'On hand', 'Reserved', 'Available', 'Delivered', ''].map(
                  (t) => (
                    <th key={t}>{t}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((i) => {
                const w = find(s.warehouses, i.warehouseId)
                return (
                  <tr key={i.id}>
                    <td>
                      <strong>{i.category}</strong>
                      <small>{i.id}</small>
                    </td>
                    <td>
                      {w.name}
                      <small>{w.location}</small>
                    </td>
                    <td>{i.onHand}</td>
                    <td>{i.reserved}</td>
                    <td>
                      <strong>{free(i)}</strong>
                    </td>
                    <td>{i.delivered}</td>
                    <td>
                      <button className="btn small" onClick={() => setEditing(i)}>
                        Update stock
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {!rows.length && <Empty>No matching inventory</Empty>}
      </Panel>
      <Panel title="Transaction history" icon={History}>
        <div className="pad timeline">
          {transactions.map((e) => (
            <div key={e.id}>
              <Package size={16} />
              <div>
                {e.message}
                <small>{stamp(e.createdAt)}</small>
              </div>
            </div>
          ))}
          {!transactions.length && <Empty>No transactions yet</Empty>}
        </div>
      </Panel>
      {(editing || params.has('add')) && (
        <StockForm
          item={editing}
          close={() => {
            setEditing(undefined)
            if (params.has('add')) setParams({})
          }}
        />
      )}
    </>
  )
}
