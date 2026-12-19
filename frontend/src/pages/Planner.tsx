import { Assistant } from '../components/Intelligence'
import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Network,
  Truck,
  ArrowRight,
  SlidersHorizontal,
  ClipboardCheck,
  ChevronRight,
  MapPin,
  TriangleAlert,
} from 'lucide-react'
import {
  Heading,
  Panel,
  Badge,
  Dialog,
  Field,
  Num,
  SubmitRow,
  Options,
  Note,
  Empty,
} from '../components/UI'
import { Replans } from '../components/Operations'
import { useDemo } from '../hooks/useDemo'
import { find } from '../services/common'
import { ready, free } from '../services/analytics'
import { type Plan, type Score } from '../services/api'
import { type Allocation, type Priority, priorities } from '../types/domain'
import { stamp } from '../utils/format'

const factors = ['shortage', 'vulnerability', 'temperature', 'waiting'] as const
const labels = ['Shortage', 'Vulnerable residents', 'Cold risk', 'Waiting time']

function Breakdown({ score }: { score: Score }) {
  return (
    <div className="space-y-3">
      <div className="between">
        <h3>Calculated priority · {score.score}/100</h3>
        <Badge value={score.priority} />
      </div>
      {factors.map((key, i) => (
        <div key={key}>
          <div className="between">
            <span>{labels[i]}</span>
            <strong>{score.points[key]?.toFixed(2) ?? 'Missing'} pts</strong>
          </div>
          <progress max={1} value={score.factors[key] ?? 0} aria-label={labels[i]} />
        </div>
      ))}
      <small>
        Largest item gap {score.inputs.shortage} · {score.inputs.vulnerability} vulnerable residents
        · Forecast low {score.inputs.temperature ?? 'unknown'}°C · Wait{' '}
        {score.inputs.waiting?.toFixed(1) ?? 'unknown'} h
      </small>
      {!!score.missing.length && (
        <small>Weights redistributed for missing inputs · {score.missing.join(', ')}</small>
      )}
    </div>
  )
}

function Detail({ plan, a, close }: { plan: Plan; a: Allocation; close: () => void }) {
  const { s, send, busy } = useDemo()
  const h = find(s.shelters, a.shelterId)
  const r = plan.needs.find((r) => r.shelterId === a.shelterId && r.category === a.category)!
  const source = find(s.warehouses, find(s.inventory, a.inventoryId).warehouseId)
  const d = s.deliveries.find((d) => d.allocationId === a.id)
  const v = s.volunteers.find((v) => v.id === (d?.volunteerId || a.suggestedId))
  const [cancel, setCancel] = useState(false)
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const priority = String(f.get('priority') || '') as Priority
    const volunteerId = String(f.get('volunteer') || '') || null
    if (
      await send(
        {
          type: 'adjust',
          id: plan.id,
          allocationId: a.id,
          reason: String(f.get('reason')),
          cancel,
          ...(!cancel
            ? {
                quantity: Number(f.get('quantity')),
                inventoryId: String(f.get('inventory')),
                priority: priority || null,
                ...(volunteerId || a.pinned ? { volunteerId } : {}),
              }
            : {}),
        },
        'Coordinator decision recorded',
      )
    )
      close()
  }
  return (
    <Dialog title="Allocation details" drawer close={close}>
      <div className="space-y-5">
        <div className="between">
          <h2>{h.name}</h2>
          <Badge value={a.status} />
        </div>
        <div className="detail-grid">
          {[
            ['Requested', r.quantity],
            ['This trip', a.quantity],
            ['Across plan', r.allocated],
            ['Unmet', r.unmet],
          ].map(([key, n]) => (
            <div key={key}>
              <small>
                {key} · {a.category}
              </small>
              <strong>{n}</strong>
            </div>
          ))}
        </div>
        <Breakdown score={plan.scores[h.id]} />
        <small>Forecast at generation · {plan.weatherSource ?? 'Simulated'}</small>
        <Assistant key={a.id} allocationId={a.id} />
        <div className="space-y-2">
          <h3>Why this delivery</h3>
          <p>
            {source.name} had {a.sourceFree} free units at selection. This trip covers {a.quantity}{' '}
            of {r.quantity} requested units. The shelter scored {plan.scores[h.id].score} out of
            100, including {plan.scores[h.id].points.vulnerability?.toFixed(1) ?? 'unknown'} points
            for vulnerable residents. The solver rewards more units at higher-scoring shelters
            before minimizing travel and trip count.
          </p>
          <div className="subtitle">
            <MapPin size={14} />
            {source.location} → {h.location} · {a.distance?.toFixed(2)} km straight-line
          </div>
          <strong>
            {d?.volunteerId ? 'Assigned' : 'Suggested'} · {v?.name ?? 'Unassigned'}
          </strong>
          <p>{a.reason}</p>
        </div>
        {(a.overrideReason || a.priorityOverride) && (
          <Note>
            Coordinator override {a.priorityOverride && '· ' + a.priorityOverride}{' '}
            {a.overrideReason}
          </Note>
        )}
        {plan.status === 'Draft' && (
          <form onSubmit={save} className="space-y-4">
            <h3>Human override</h3>
            <label className="check">
              <input
                type="checkbox"
                checked={cancel}
                onChange={(e) => setCancel(e.target.checked)}
              />
              Cancel proposed delivery
            </label>
            {!cancel && (
              <>
                <Num name="quantity" label="Allocation quantity" value={a.quantity} min={1} />
                <Field label="Supply warehouse">
                  <select name="inventory" defaultValue={a.inventoryId}>
                    {s.inventory
                      .filter((i) => i.category === a.category)
                      .map((i) => (
                        <option key={i.id} value={i.id}>
                          {find(s.warehouses, i.warehouseId).name} · {free(i)} free
                        </option>
                      ))}
                  </select>
                </Field>
                <Field label="Volunteer at confirmation">
                  <select name="volunteer" defaultValue={a.pinned ? a.suggestedId : ''}>
                    <option value="">Leave open to claim</option>
                    {s.volunteers.filter(ready).map((v) => (
                      <option value={v.id} key={v.id}>
                        {v.name} · capacity {v.capacity}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Dispatch priority for this shelter">
                  <select name="priority" defaultValue={a.priorityOverride ?? ''}>
                    <option value="">Calculated priority</option>
                    <Options values={priorities} />
                  </select>
                </Field>
                <small>
                  Dispatch priority affects queue order within this plan. The original score stays
                  visible.
                </small>
              </>
            )}
            <Field label="Reason for override">
              <textarea required maxLength={500} name="reason" rows={2} />
            </Field>
            <button className="btn primary" disabled={busy}>
              Save override
            </button>
          </form>
        )}
      </div>
    </Dialog>
  )
}

export default function Planner() {
  const { live, send, busy } = useDemo()
  const [params, setParams] = useSearchParams()
  const [configure, show] = useState(false)
  const [cancel, setCancel] = useState(false)
  const [selection, select] = useState('')
  const [weights, setWeights] = useState({
    shortage: 35,
    vulnerability: 30,
    temperature: 20,
    waiting: 15,
  })
  if (!live) return null
  const s = live
  const selected = s.allocations.find((a) => a.id === params.get('view'))
  const plan = s.plans.find((p) => p.id === (selected?.planId || selection)) ?? s.plans[0]
  const rows = plan ? s.allocations.filter((a) => a.planId === plan.id) : []
  const breakdown = plan?.scores ?? s.scores
  const calculated = plan?.needs.filter((n) => n.category === 'Blankets') ?? []
  const count = calculated.reduce((n, r) => n + r.quantity, 0)
  const allocated = calculated.reduce((n, r) => n + r.allocated, 0)
  const confirmed = !!plan && ['Confirmed', 'In Progress'].includes(plan.status)
  async function generate() {
    const values = Object.fromEntries(Object.entries(weights).map(([k, v]) => [k, v / 100]))
    if (await send({ type: 'generate', weights: values }, 'Draft calculated · stock unchanged')) {
      select('')
      setParams({})
    }
  }
  return (
    <>
      <Heading
        title="Smart Allocation"
        subtitle="Priority scoring and multi-warehouse planning · OR-Tools"
      >
        <button className="btn" onClick={() => show(true)}>
          <SlidersHorizontal />
          Weights
        </button>
        <button className="btn primary" disabled={busy} onClick={generate}>
          <Network />
          {busy ? 'Updating…' : 'Generate allocation plan'}
        </button>
      </Heading>
      <section className="panel plan-summary">
        <div className="between">
          <h2>
            <ClipboardCheck size={20} />
            {plan ? 'Allocation plan' : 'Ready to plan'}
          </h2>
          {plan ? (
            <Badge value={plan.status} color={confirmed ? 'green' : 'blue'} />
          ) : (
            <Badge value="No reservations yet" color="grey" />
          )}
        </div>
        <div className="plan-totals">
          {(plan
            ? [
                ['Blankets requested', count],
                ['Blankets allocated', allocated],
                ['Unmet in plan', count - allocated],
                ['Delivery trips', rows.length],
              ]
            : [
                ['Blankets needed', s.metrics.demand],
                ['Available blankets', s.metrics.available],
                ['Projected shortage', s.metrics.gap],
                ['Volunteers ready', s.metrics.readyCount],
              ]
          ).map(([label, value]) => (
            <div key={label}>
              <small>{label}</small>
              <strong>{value}</strong>
            </div>
          ))}
        </div>
        {plan ? (
          <>
            <div className="actions">
              {plan.status === 'Draft' && (
                <button
                  className="btn primary"
                  disabled={busy || !rows.length}
                  onClick={() =>
                    void send(
                      { type: 'confirm', id: plan.id },
                      'Plan confirmed · supplies reserved',
                    )
                  }
                >
                  <ClipboardCheck />
                  Confirm plan
                </button>
              )}
              {confirmed && (
                <Link to="/volunteers" className="btn primary">
                  Open deliveries
                  <ArrowRight />
                </Link>
              )}
              {(confirmed || plan.status === 'Draft') && (
                <button className="btn" disabled={busy} onClick={() => setCancel(true)}>
                  Cancel plan
                </button>
              )}
              <select
                aria-label="Plan history"
                value={plan.id}
                onChange={(e) => {
                  select(e.target.value)
                  setParams({})
                }}
              >
                {s.plans.map((p, i) => (
                  <option value={p.id} key={p.id}>
                    {i === 0 ? 'Latest · ' : ''}
                    {p.status} · {stamp(p.createdAt)} · {p.id.slice(-5)}
                  </option>
                ))}
              </select>
            </div>
            <small className="mt-3">
              {plan.status === 'Draft' ? 'Draft only. Generating again replaces this draft. ' : ''}
              {plan.modified
                ? 'Quantities or assignments have changed since the original optimization.'
                : plan.solver}{' '}
              Up to five sequential trips per eligible volunteer.
            </small>
          </>
        ) : (
          <p>
            Generate a draft for all outstanding items. Review suggested pickups and volunteers
            before reserving stock.
          </p>
        )}
      </section>
      {plan && (
        <Panel
          title="Delivery plan"
          icon={Truck}
          extra={<small>Estimated straight-line distances</small>}
        >
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  {[
                    'Shelter',
                    'Priority',
                    'Supply source',
                    'Quantity',
                    'Volunteer',
                    'Status',
                    '',
                  ].map((t) => (
                    <th key={t}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => {
                  const h = find(s.shelters, a.shelterId)
                  const source = find(s.warehouses, find(s.inventory, a.inventoryId).warehouseId)
                  const v = s.deliveries.find((d) => d.allocationId === a.id)?.volunteerId
                  return (
                    <tr key={a.id}>
                      <td>
                        <strong>{h.name}</strong>
                        <small>{a.overrideReason ? 'Coordinator override' : h.location}</small>
                      </td>
                      <td>
                        <Badge value={a.priorityOverride || breakdown[h.id].priority} />
                        <small>{breakdown[h.id].score} / 100</small>
                      </td>
                      <td>
                        {source.name}
                        <small>{a.distance} km</small>
                      </td>
                      <td>
                        <strong>{a.quantity}</strong>
                        <small>{a.category}</small>
                      </td>
                      <td>
                        {s.volunteers.find((r) => r.id === (v || a.suggestedId))?.name}
                        <small>{v ? 'Assigned' : a.pinned ? 'On confirmation' : 'Suggested'}</small>
                      </td>
                      <td>
                        <Badge value={a.status} />
                      </td>
                      <td>
                        <button className="text-link" onClick={() => setParams({ view: a.id })}>
                          Details
                          <ChevronRight size={14} />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {!rows.length && (
            <Empty>
              No feasible trips in this plan. Check free stock, available volunteers and remaining
              needs.
            </Empty>
          )}
        </Panel>
      )}
      {plan && (
        <Panel title="Outstanding after this plan" icon={TriangleAlert}>
          <div className="pad space-y-3">
            {plan.needs
              .filter((r) => r.unmet)
              .map((r) => (
                <div className="between" key={r.shelterId + r.category}>
                  <span>
                    {find(s.shelters, r.shelterId).name} · {r.category}
                  </span>
                  <strong>{r.unmet} unmet</strong>
                </div>
              ))}
            {!plan.needs.some((r) => r.unmet) && (
              <p>All requested units in this plan are covered.</p>
            )}
            <small>
              {plan.freeByItem && (
                <>
                  At generation, {plan.eligibleCount} eligible volunteers could make up to{' '}
                  {plan.tripLimit} trips.{' '}
                  {count > 0 && (
                    <>
                      Free blankets across all depots · {plan.freeByItem.Blankets ?? 0}.{' '}
                      {count > (plan.freeByItem.Blankets ?? 0) && (
                        <>
                          Stock alone left at least {count - (plan.freeByItem.Blankets ?? 0)}{' '}
                          requests for blankets unmet.{' '}
                        </>
                      )}
                    </>
                  )}
                  {plan.eligibleCount === 0 && 'No volunteer was available to carry supplies. '}
                  {count > allocated &&
                    (plan.freeByItem.Blankets ?? 0) > allocated &&
                    plan.eligibleCount !== 0 &&
                    (plan.modified
                      ? 'Review changes to the original plan. '
                      : 'Trip and capacity limits apply across all items. ')}
                </>
              )}
              Reservations in other plans are excluded.
            </small>
          </div>
        </Panel>
      )}
      <Panel
        title="Shelter priority"
        icon={Network}
        extra={
          <small>
            Decision support ·{' '}
            {plan
              ? (plan.weatherSource ?? 'Simulated') + ' at generation'
              : live.weather.source + ' · ' + live.weather.status}
          </small>
        }
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Shelter</th>
                <th>Score</th>
                {labels.map((label, i) => (
                  <th key={label}>
                    {label} ·{' '}
                    {plan ? Math.round((plan.weights[factors[i]] ?? 0) * 100) : [35, 30, 20, 15][i]}
                    %
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.shelters
                .filter((h) => breakdown[h.id])
                .sort((a, b) => breakdown[b.id].score - breakdown[a.id].score)
                .map((h) => (
                  <tr key={h.id}>
                    <td>{h.name}</td>
                    <td>
                      <strong>{breakdown[h.id].score}</strong>
                    </td>
                    {factors.map((k) => (
                      <td key={k}>{breakdown[h.id].points[k]?.toFixed(2) ?? 'Missing'}</td>
                    ))}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <Replans />
      {selected && selected.planId && plan && (
        <Detail plan={plan} a={selected} close={() => setParams({})} />
      )}
      {configure && (
        <Dialog title="Priority weights" close={() => show(false)}>
          <form
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              const next = Object.fromEntries(
                factors.map((k) => [k, Number(f.get(k))]),
              ) as typeof weights
              if (Object.values(next).reduce((n, x) => n + x, 0) !== 100) {
                e.currentTarget
                  .querySelector('input')!
                  .setCustomValidity('Weights must add up to 100%.')
                e.currentTarget.reportValidity()
                return
              }
              setWeights(next)
              show(false)
            }}
            onInput={(e) => e.currentTarget.querySelector('input')!.setCustomValidity('')}
          >
            {factors.map((k, i) => (
              <Num key={k} label={labels[i] + ' (%)'} value={weights[k]} name={k} max={100} />
            ))}
            <small className="wide">
              Weights must total 100%. Generate a new plan to apply them.
            </small>
            <SubmitRow label="Use weights" close={() => show(false)} />
          </form>
        </Dialog>
      )}
      {cancel && plan && (
        <Dialog title="Cancel this plan?" close={() => setCancel(false)} compact>
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault()
              if (
                await send(
                  {
                    type: 'cancelPlan',
                    id: plan.id,
                    reason: String(new FormData(e.currentTarget).get('reason')),
                  },
                  'Plan cancelled',
                )
              )
                setCancel(false)
            }}
          >
            <Note>
              Undelivered reservations will be released. In-transit custody must be resolved first.
            </Note>
            <Field label="Cancellation reason">
              <textarea name="reason" required maxLength={500} />
            </Field>
            <SubmitRow close={() => setCancel(false)} label="Confirm cancellation" />
          </form>
        </Dialog>
      )}
    </>
  )
}
