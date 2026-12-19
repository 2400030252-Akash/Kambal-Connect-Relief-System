import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Truck, UsersRound, History, PackageCheck, ArrowRight } from 'lucide-react'
import { useDemo } from '../hooks/useDemo'
import { Heading, Panel, Badge, Note, Dialog, Field, Empty, SubmitRow } from '../components/UI'
import { find } from '../services/common'
import { ready } from '../services/analytics'
import { limit } from '../services/allocation'
import { initials, stamp } from '../utils/format'

export default function Volunteers() {
  const { s, m, send, guest } = useDemo()
  const [claimId, setClaim] = useState('')
  const claim = m.pending.find((a) => a.id === claimId)
  const eligible = s.volunteers.filter((v) => ready(v) && v.capacity >= (claim?.quantity ?? 0))
  const past = s.deliveries.filter((d) => d.status === 'Delivered' || d.status === 'Cancelled')
  return (
    <>
      <Heading
        title="Volunteer Operations"
        subtitle={m.readyCount + ' ready to claim · ' + m.active.length + ' active deliveries'}
      />
      <Note>
        {guest
          ? 'Read-only guest preview · Synthetic volunteer roster and deliveries. Sign in as a coordinator for atomic DynamoDB claims and EventBridge cancellation reassignment.'
          : 'Local demo · Claims are checked in this browser. Cancelled assignments return to the queue for manual claiming.'}
      </Note>
      <div className="vol-grid">
        {s.volunteers.map((v) => {
          const current = s.deliveries.find(
            (d) => d.volunteerId === v.id && (d.status === 'Assigned' || d.status === 'In Transit'),
          )
          const count = past.filter(
            (d) => d.volunteerId === v.id && d.status === 'Delivered',
          ).length
          return (
            <div key={v.id} className="panel volunteer" id={v.id}>
              <div className="between">
                <span className="avatar">{initials(v.name)}</span>
                <Badge value={v.status} />
              </div>
              <h3>{v.name}</h3>
              <small>{v.contact}</small>
              <div className="mt-3">Capacity · {v.capacity} blankets</div>
              <small>
                {current ? 'Assigned ' + current.allocationId : count + ' deliveries completed'}
              </small>
            </div>
          )
        })}
      </div>
      <Panel
        title="Assigned deliveries"
        icon={Truck}
        extra={<small>{m.active.length} active</small>}
      >
        {m.active.map((a) => {
          const d = s.deliveries.find((d) => d.allocationId === a.id && d.status === a.status)!
          return (
            <div className="delivery-row" key={a.id}>
              <div>
                <strong>{find(s.shelters, a.shelterId).name}</strong>
                <small>
                  {find(s.volunteers, d.volunteerId).name} · {a.quantity} blankets
                </small>
              </div>
              <Badge value={a.status} />
              <div className="actions">
                <button
                  className="btn small"
                  onClick={() =>
                    void send({ type: 'cancel', id: a.id }, 'Cancelled · available to claim again')
                  }
                >
                  Cancel delivery
                </button>
                {a.status === 'Assigned' && (
                  <button
                    className="btn small"
                    onClick={() => void send({ type: 'depart', id: a.id }, 'Delivery in transit')}
                  >
                    Start transit
                  </button>
                )}
                <button
                  className="btn primary small"
                  onClick={() =>
                    void send(
                      { type: 'deliver', id: a.id },
                      'Delivery recorded · stock and shelter updated',
                    )
                  }
                >
                  <PackageCheck />
                  Mark delivered
                </button>
              </div>
            </div>
          )
        })}
        {!m.active.length && <Empty>No active deliveries. Claim an assignment below.</Empty>}
      </Panel>
      <Panel
        title="Available assignments"
        icon={UsersRound}
        extra={
          <Link className="text-link" to="/allocation">
            Sample plan
            <ArrowRight size={15} />
          </Link>
        }
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {['Destination', 'Pickup', 'Blankets', 'Priority', ''].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {m.pending.map((a) => {
                const h = find(s.shelters, a.shelterId)
                const w = find(s.warehouses, find(s.inventory, a.inventoryId).warehouseId)
                return (
                  <tr key={a.id}>
                    <td>
                      <strong>{h.name}</strong>
                      <small>{h.location}</small>
                    </td>
                    <td>
                      {w.name}
                      <small>{w.location}</small>
                    </td>
                    <td>{a.quantity}</td>
                    <td>
                      <Badge value={h.priority} />
                    </td>
                    <td>
                      {limit(s, a) < a.quantity ? (
                        <Link className="text-link" to={'/allocation?view=' + a.id}>
                          Review quantity
                        </Link>
                      ) : (
                        <button className="btn small" onClick={() => setClaim(a.id)}>
                          Claim delivery
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {!m.pending.length && <Empty>No available assignments</Empty>}
      </Panel>
      <Panel title="Delivery history" icon={History}>
        <div className="pad space-y-4">
          {past.map((d) => {
            const a = find(s.allocations, d.allocationId)
            return (
              <div key={d.id} className="between">
                <div>
                  {find(s.volunteers, d.volunteerId).name} · {find(s.shelters, a.shelterId).name}
                  <small>
                    {stamp(d.updatedAt)}
                    {d.status === 'Delivered' && ' · ' + a.quantity + ' blankets'}
                  </small>
                </div>
                <Badge value={d.status} />
              </div>
            )
          })}
          {!past.length && <Empty>No previous deliveries</Empty>}
        </div>
      </Panel>
      {claim && (
        <Dialog title="Claim delivery" compact close={() => setClaim('')}>
          <p className="mb-4">
            {claim.quantity} blankets for {find(s.shelters, claim.shelterId).name}
          </p>
          {eligible.length ? (
            <form
              className="space-y-5"
              onSubmit={async (e) => {
                e.preventDefault()
                if (
                  await send(
                    {
                      type: 'claim',
                      id: claim.id,
                      volunteerId: String(new FormData(e.currentTarget).get('volunteer')),
                    },
                    'Delivery claimed · blankets reserved',
                  )
                )
                  setClaim('')
              }}
            >
              <Field label="Volunteer">
                <select name="volunteer">
                  {eligible.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} · Capacity {v.capacity}
                    </option>
                  ))}
                </select>
              </Field>
              <SubmitRow close={() => setClaim('')} label="Confirm claim" />
            </form>
          ) : (
            <Note>
              No available volunteer can carry this load. Review the quantity in Smart Allocation or
              complete a delivery first.
            </Note>
          )}
        </Dialog>
      )}
    </>
  )
}
