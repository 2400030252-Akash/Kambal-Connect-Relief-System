import { Activity, Bot, Warehouse } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ago } from '../utils/format'
import { useDemo } from '../hooks/useDemo'
import { Panel, Badge, Empty, SeeAll } from './UI'

export function Replans({ compact = false }: { compact?: boolean }) {
  const { live } = useDemo()
  if (!live) return null
  const events = live.replans.slice(0, compact ? 3 : 12)
  return (
    <Panel
      title="Replanning history"
      icon={Activity}
      extra={compact ? <SeeAll to="/allocation" /> : undefined}
    >
      <div className="pad space-y-4">
        {events.map((r) => (
          <div key={r.id} className="history-entry">
            <div className="between">
              <Badge
                value={r.result}
                color={
                  r.result === 'Reassigned'
                    ? 'green'
                    : r.result === 'Review required' || r.result === 'Awaiting reassignment'
                      ? 'red'
                      : 'blue'
                }
              />
              <small>{ago(r.createdAt)}</small>
            </div>
            <p>{r.reason}</p>
            {r.deliveryId && <small>{r.deliveryId}</small>}
          </div>
        ))}
        {!events.length && <Empty>No replanning events yet</Empty>}
      </div>
    </Panel>
  )
}
export function Automation() {
  const { live } = useDemo()
  if (!live) return null
  const events = live.events.filter((e) => e.name && e.name !== 'InventoryUpdated').slice(0, 5)
  return (
    <div className="split">
      <Panel
        title="Automation activity"
        icon={Bot}
        extra={<SeeAll to="/volunteers">Deliveries</SeeAll>}
      >
        <div className="pad timeline">
          {events.map((e) => (
            <div key={e.id}>
              <Activity size={15} />
              <div>
                {e.message}
                <small>{ago(e.createdAt)}</small>
              </div>
            </div>
          ))}
          {!events.length && <Empty>Generate a plan to see activity.</Empty>}
        </div>
      </Panel>
      <Replans compact />
    </div>
  )
}
export function ProgressStrip({ impact = false }: { impact?: boolean }) {
  const { live } = useDemo()
  if (!live) return null
  const m = live.metrics
  const fields = impact
    ? [
        ['Draft blankets', m.planned],
        ['Confirmed blankets', m.inProgress],
        ['Outside plans', m.unplanned],
        ['Reassignments', m.attempts ? m.replanSuccess + '%' : '—'],
      ]
    : [
        ['Blankets reserved', m.blanketReserved],
        ['Blankets delivered', m.covered],
        ['Active deliveries', m.activeCount],
        ['Volunteers ready', m.readyCount],
      ]
  return (
    <section className="panel progress-strip">
      <Link to={impact ? '/allocation' : '/inventory'}>
        <Warehouse size={17} />
        {impact ? 'Coverage' : 'Dispatch'}
      </Link>
      {fields.map(([label, value]) => (
        <div key={label}>
          <small>{label}</small>
          <strong>{value}</strong>
        </div>
      ))}
    </section>
  )
}
