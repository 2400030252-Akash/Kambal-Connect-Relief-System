import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Network,
  UsersRound,
  PackageCheck,
  TriangleAlert,
  Truck,
  SlidersHorizontal,
  ArrowRight,
  Info,
} from 'lucide-react'
import { useDemo } from '../hooks/useDemo'
import {
  Heading,
  Note,
  Panel,
  Badge,
  Dialog,
  Field,
  Num,
  SubmitRow,
  Metric,
  Empty,
} from '../components/UI'
import { priorities, type Allocation as Row } from '../types/domain'
import { free, need, sum } from '../services/analytics'
import { limit, sampleAllocation } from '../services/allocation'
import { find } from '../services/common'

function Explain({ a, close }: { a: Row; close: () => void }) {
  const { s, send } = useDemo()
  const h = find(s.shelters, a.shelterId)
  const [source, setSource] = useState(a.inventoryId)
  const max = limit(s, a, source)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (
      await send(
        {
          type: 'override',
          id: a.id,
          quantity: Number(new FormData(e.currentTarget).get('quantity')),
          inventoryId: source,
        },
        'Sample allocation updated',
      )
    )
      close()
  }
  return (
    <Dialog title="Allocation details" close={close} drawer>
      <div className="space-y-5">
        <div>
          <h2>{h.name}</h2>
          <small>
            {a.id} · {a.quantity} blankets
          </small>
        </div>
        <div className="between">
          <Badge value={h.priority} />
          <Badge value={a.status} />
        </div>
        <h3>Example explanation</h3>
        <p>
          The shelter has {need(h)} people without blankets and {h.children + h.elderly} children
          and elderly residents. A coordinator could use the size of the shortage, vulnerable
          residents and time spent waiting to prioritize this delivery.
        </p>
        <Note>
          Sample quantities are fixed until edited. They are not computed by a live optimizer.
        </Note>
        {a.status === 'Planned' ? (
          <form className="space-y-4" onSubmit={submit}>
            <h3>Human override</h3>
            <Field label="Supply source">
              <select value={source} onChange={(e) => setSource(e.target.value)}>
                {s.inventory
                  .filter((i) => i.category === 'Blankets')
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      {find(s.warehouses, i.warehouseId).name} · {free(i)} free
                    </option>
                  ))}
              </select>
            </Field>
            <Num label="Allocation quantity" name="quantity" min={1} max={max} value={a.quantity} />
            <small>
              Maximum for this assignment is {max}. Stock is reserved when a volunteer claims the
              delivery.
            </small>
            <SubmitRow label="Save override" close={close} />
          </form>
        ) : (
          <p>Only unclaimed assignments can be edited.</p>
        )}
        <Link className="text-link" to="/volunteers">
          Volunteer Operations <ArrowRight size={16} />
        </Link>
      </div>
    </Dialog>
  )
}
export default function Allocation() {
  const { m, s, guest } = useDemo()
  const [params, setParams] = useSearchParams()
  const [info, show] = useState(false)
  const rows = sampleAllocation.preview(s)
  const selected = s.allocations.find((a) => a.id === params.get('view'))
  const conflicts =
    s.inventory.some(
      (i) =>
        sum(
          m.pending.filter((a) => a.inventoryId === i.id),
          (a) => a.quantity,
        ) > free(i),
    ) || m.pending.some((a) => a.quantity > limit(s, a))
  return (
    <>
      <Heading title="Smart Allocation" subtitle="Blanket planning · Coordinator review">
        <button className="btn primary" onClick={() => show(true)}>
          <Network />
          Generate allocation plan
        </button>
      </Heading>
      <Note>
        {guest
          ? 'Read-only guest preview · Sample allocation plan from synthetic Delhi NCR data. Sign in as a coordinator for live OR-Tools CP-SAT optimization and DynamoDB reservations.'
          : 'Example allocation plan · Live optimization and replanning are planned for Phase 2. Only claimed deliveries reserve stock.'}
      </Note>
      <div className="metrics">
        <Metric icon={UsersRound} label="Total demand" value={m.demand} color="orange" />
        <Metric icon={PackageCheck} label="Available inventory" value={m.available} color="green" />
        <Metric icon={Truck} label="Committed blankets" value={m.inProgress} />
        <Metric icon={TriangleAlert} label="Unmet after stock" value={m.gap} color="red" />
      </div>
      {conflicts && (
        <div className="warning">
          The sample plan exceeds current stock or shelter need. Review quantities before claiming.
        </div>
      )}
      <Panel
        title="Example allocation plan"
        icon={Network}
        extra={<span className="muted">{sum(rows, (a) => a.quantity)} blankets</span>}
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {['Shelter', 'Priority', 'Source', 'Quantity', 'Volunteer', 'Status', ''].map(
                  (x) => (
                    <th key={x}>{x}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => {
                const h = find(s.shelters, a.shelterId)
                const delivery = s.deliveries.find(
                  (d) => d.allocationId === a.id && d.status !== 'Cancelled',
                )
                return (
                  <tr key={a.id}>
                    <td>
                      <strong>{h.name}</strong>
                      <small>{need(h)} needed</small>
                    </td>
                    <td>
                      <Badge value={h.priority} />
                    </td>
                    <td>{find(s.warehouses, find(s.inventory, a.inventoryId).warehouseId).name}</td>
                    <td>{a.quantity}</td>
                    <td>
                      {delivery ? find(s.volunteers, delivery.volunteerId).name : 'Unassigned'}
                    </td>
                    <td>
                      <Badge value={a.status} />
                    </td>
                    <td>
                      <button className="text-link" onClick={() => setParams({ view: a.id })}>
                        <Info size={15} />
                        Details
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {!rows.length && <Empty>No pending allocations</Empty>}
      </Panel>
      <div className="split">
        <Panel title="Priority configuration preview" icon={SlidersHorizontal}>
          <div className="pad space-y-3">
            {['Blanket shortage', 'Vulnerable residents', 'Time waiting'].map((label, i) => (
              <div key={label} className="between">
                {label}
                <strong>{[50, 30, 20][i]}%</strong>
              </div>
            ))}
            <small>Illustrative weights only</small>
          </div>
        </Panel>
        <Panel title="Shelter priority breakdown">
          <div className="pad space-y-3">
            {priorities.map((p) => (
              <div className="between" key={p}>
                <Badge value={p} />
                <strong>{s.shelters.filter((h) => h.priority === p).length} shelters</strong>
              </div>
            ))}
          </div>
        </Panel>
      </div>
      {selected && <Explain a={selected} close={() => setParams({})} />}
      {info && (
        <Dialog title={guest ? 'Sample plan preview' : 'Example plan only'} close={() => show(false)} compact>
          <p>
            {guest
              ? `Guest preview displays ${rows.length} synthetic sample assignments for exploration. Sign in as a coordinator to generate and confirm optimal OR-Tools CP-SAT plans in DynamoDB.`
              : `The live allocation engine will be connected in Phase 2. The current sample has ${rows.length} outstanding assignments. You can review each one and override its quantity or warehouse.`}
          </p>
          <button className="btn primary mt-5" onClick={() => show(false)}>
            Review sample plan
          </button>
        </Dialog>
      )}
    </>
  )
}
