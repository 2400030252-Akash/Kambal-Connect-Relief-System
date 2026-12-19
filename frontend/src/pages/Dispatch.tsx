import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Truck, UsersRound, History, PackageCheck, ArrowRight, RefreshCcw } from 'lucide-react'
import { useDemo } from '../hooks/useDemo'
import { Heading, Panel, Badge, Note, Dialog, Field, Empty, SubmitRow } from '../components/UI'
import { Replans } from '../components/Operations'
import { find } from '../services/common'
import { ready } from '../services/analytics'
import { initials, stamp } from '../utils/format'
import { priorities, type Allocation } from '../types/domain'

export default function Dispatch() {
  const { live, send, busy } = useDemo()
  const [claimId, setClaim] = useState('')
  const [reviewId, review] = useState('')
  if (!live) return null
  const s = live
  const active = s.deliveries.filter((d) =>
    ['Assigned', 'In Transit', 'Review required'].includes(d.status),
  )
  const eligible = (a: Allocation) =>
    s.volunteers
      .filter((v) => ready(v) && v.capacity >= a.quantity)
      .sort((v, w) => Number(w.id === a.suggestedId) - Number(v.id === a.suggestedId))
  const rank = (a: Allocation) =>
    priorities.indexOf(
      a.priorityOverride ??
        s.plans.find((p) => p.id === a.planId)?.scores[a.shelterId].priority ??
        'Low',
    )
  const waiting = s.allocations
    .filter((a) => ['Reserved', 'Awaiting reassignment'].includes(a.status))
    .sort(
      (a, b) =>
        Number(b.status === 'Awaiting reassignment') -
          Number(a.status === 'Awaiting reassignment') ||
        rank(a) - rank(b) ||
        Number(b.category === 'Blankets') - Number(a.category === 'Blankets') ||
        Number(eligible(b).length > 1) - Number(eligible(a).length > 1),
    )
  const claim = waiting.find((a) => a.id === claimId)
  const completed = s.deliveries.filter((d) => d.status === 'Delivered')
  const result = s.replans.find((r) => r.originalId)
  return (
    <>
      <Heading
        title="Volunteer Operations"
        subtitle={
          s.metrics.readyCount +
          ' ready to claim · ' +
          active.length +
          ' active · ' +
          waiting.length +
          ' awaiting pickup'
        }
      >
        <Link className="btn" to="/allocation">
          Smart Allocation
          <ArrowRight />
        </Link>
      </Heading>
      <div className="vol-grid">
        {s.volunteers.map((v) => {
          const current = active.find((d) => d.volunteerId === v.id)
          return (
            <div className="panel volunteer" id={v.id} key={v.id}>
              <div className="between">
                <span className="avatar">{initials(v.name)}</span>
                <Badge value={v.status} />
              </div>
              <h3>{v.name}</h3>
              <small>{v.contact}</small>
              <div className="mt-3">Capacity · {v.capacity} units</div>
              <small>
                Completed trips · {completed.filter((d) => d.volunteerId === v.id).length}
              </small>
              <button
                className="text-link mt-2"
                disabled={busy || current?.status === 'Review required'}
                onClick={() =>
                  void send(
                    {
                      type: 'availability',
                      id: v.id,
                      status: v.status === 'Unavailable' ? 'Available' : 'Unavailable',
                    },
                    'Availability updated',
                  )
                }
              >
                {v.status === 'Unavailable' ? 'Make available' : 'Mark unavailable'}
              </button>
            </div>
          )
        })}
      </div>
      {!!s.pending.length && (
        <div className="warning" role="status">
          Replanning pending · {s.pending.length} deliveries awaiting EventBridge. Supplies remain
          reserved.
        </div>
      )}
      {result && !s.pending.length && (
        <div className={result.result === 'Reassigned' ? 'note' : 'warning'} role="status">
          <RefreshCcw size={18} />
          <div>
            <strong>Last replanning event · {result.result}</strong>
            <p>{result.reason}</p>
            <small>
              {result.trigger === 'VolunteerCancelled'
                ? 'Volunteer cancelled'
                : result.trigger === 'CustodyReviewed'
                  ? 'Return verified by coordinator'
                  : 'Volunteer availability changed'}{' '}
              · {stamp(result.createdAt)}
            </small>
          </div>
        </div>
      )}
      <Panel title="Assigned deliveries" icon={Truck} extra={<small>{active.length} active</small>}>
        {active.map((d) => {
          const a = find(s.allocations, d.allocationId)
          const v = find(s.volunteers, d.volunteerId)
          return (
            <div key={d.id} className="trip">
              <div className="between">
                <div>
                  <strong>
                    {find(s.shelters, a.shelterId).name} · {a.quantity} {a.category}
                  </strong>
                  <small>
                    {v.name} ·{' '}
                    {find(s.warehouses, find(s.inventory, a.inventoryId).warehouseId).name} ·{' '}
                    {a.distance} km straight-line
                  </small>
                </div>
                <Badge value={d.status} />
              </div>
              <small>{a.reason}</small>
              <div className="actions">
                {d.status === 'Review required' ? (
                  <button className="btn" onClick={() => review(d.id)}>
                    Review custody
                  </button>
                ) : (
                  <>
                    <button
                      className="btn small"
                      disabled={busy}
                      onClick={() =>
                        void send({ type: 'cancel', id: d.id }, 'Cancellation recorded')
                      }
                    >
                      <RefreshCcw />
                      {d.status === 'In Transit'
                        ? 'Cancel for review'
                        : 'Simulate Volunteer Cancellation'}
                    </button>
                    {d.status === 'Assigned' && (
                      <button
                        className="btn small"
                        disabled={busy}
                        onClick={() =>
                          void send({ type: 'depart', id: d.id }, 'Delivery in transit')
                        }
                      >
                        Start delivery
                      </button>
                    )}
                    <button
                      className="btn primary small"
                      disabled={busy}
                      onClick={() =>
                        void send(
                          { type: 'deliver', id: d.id },
                          'Delivery completed · inventory and impact updated',
                        )
                      }
                    >
                      <PackageCheck />
                      Mark delivered
                    </button>
                  </>
                )}
              </div>
            </div>
          )
        })}
        {!active.length && <Empty>No active deliveries. Claim a reserved trip to begin.</Empty>}
      </Panel>
      <Panel
        title="Available assignments"
        icon={UsersRound}
        extra={<small>One active trip per volunteer</small>}
      >
        {waiting.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  {['Destination', 'Pickup', 'Load', 'Status', 'Suggested', ''].map((t) => (
                    <th key={t}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {waiting.map((a) => {
                  const options = s.pending.includes(a.id) ? [] : eligible(a)
                  const h = find(s.shelters, a.shelterId)
                  return (
                    <tr key={a.id}>
                      <td>
                        <strong>{h.name}</strong>
                        <small>
                          {h.location} · {priorities[rank(a)]}
                        </small>
                      </td>
                      <td>
                        {find(s.warehouses, find(s.inventory, a.inventoryId).warehouseId).name}
                        <small>{a.distance} km straight-line</small>
                      </td>
                      <td>
                        {a.quantity} {a.category}
                      </td>
                      <td>
                        <Badge value={a.status} />
                      </td>
                      <td>
                        {options.find((v) => v.id === a.suggestedId)?.name ?? 'Open claim'}
                        <small>{options.length} eligible</small>
                      </td>
                      <td>
                        {options.length ? (
                          <button
                            className="btn small"
                            disabled={busy}
                            onClick={() => setClaim(a.id)}
                          >
                            Claim delivery
                          </button>
                        ) : (
                          <small>
                            {s.pending.includes(a.id)
                              ? 'Replanning pending'
                              : 'No eligible volunteer'}
                          </small>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty flex-col">
            No unclaimed trips.
            <Link className="text-link" to="/allocation">
              Generate and confirm a plan
              <ArrowRight size={15} />
            </Link>
          </div>
        )}
      </Panel>
      <div className="split">
        <Replans />
        <Panel title="Delivery history" icon={History}>
          <div className="pad space-y-4">
            {completed.map((d) => {
              const a = find(s.allocations, d.allocationId)
              return (
                <div key={d.id} className="between">
                  <div>
                    {find(s.volunteers, d.volunteerId).name} · {find(s.shelters, a.shelterId).name}
                    <small>
                      {stamp(d.updatedAt)} · {a.quantity} {a.category}
                    </small>
                  </div>
                  <Badge value={d.status} />
                </div>
              )
            })}
          </div>
        </Panel>
      </div>
      {claim && (
        <Dialog title="Claim delivery" close={() => setClaim('')} compact>
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault()
              if (
                await send(
                  {
                    type: 'claim',
                    id: claim.id,
                    volunteerId: String(new FormData(e.currentTarget).get('volunteer')),
                  },
                  'Delivery claimed',
                )
              )
                setClaim('')
            }}
          >
            <h3>
              {claim.quantity} {claim.category} · {find(s.shelters, claim.shelterId).name}
            </h3>
            <small>{claim.reason}</small>
            <Field label="Volunteer">
              <select name="volunteer" required>
                {eligible(claim).map((v) => (
                  <option value={v.id} key={v.id}>
                    {v.name} · Capacity {v.capacity}
                  </option>
                ))}
              </select>
            </Field>
            <SubmitRow label="Confirm claim" close={() => setClaim('')} />
          </form>
        </Dialog>
      )}
      {reviewId && (
        <Dialog title="Review custody" close={() => review('')} compact>
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              if (
                await send(
                  {
                    type: 'review',
                    id: reviewId,
                    action: f.get('outcome') as 'returned' | 'delivered',
                    reason: String(f.get('reason')),
                  },
                  'Custody verified',
                )
              )
                review('')
            }}
          >
            <Note>
              Verify the goods physically before updating this trip. A confirmed return starts a new
              volunteer search.
            </Note>
            <Field label="Verified outcome">
              <select name="outcome" required defaultValue="">
                <option value="">Choose outcome</option>
                <option value="returned">Returned to depot</option>
                <option value="delivered">Delivered to shelter</option>
              </select>
            </Field>
            <Field label="Verification notes">
              <textarea required name="reason" maxLength={500} />
            </Field>
            <SubmitRow label="Record decision" close={() => review('')} />
          </form>
        </Dialog>
      )}
    </>
  )
}
