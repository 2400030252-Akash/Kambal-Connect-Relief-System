import { Assistant } from '../components/Intelligence'
import { ProgressStrip, Automation } from '../components/Operations'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  UsersRound,
  PackageOpen,
  TriangleAlert,
  HouseHeart,
  HandHeart,
  Siren,
  Plus,
  Zap,
  ChevronDown,
  ArrowRight,
  MapPin,
  CloudSun,
  ArrowUpRight,
  ChevronRight,
  Clock3,
  ListChecks,
  Package,
  Activity,
  Network,
  UserRound,
  Truck,
  House,
} from 'lucide-react'
import { useDemo } from '../hooks/useDemo'
import { Heading, Metric, Panel, SeeAll, Empty, Badge, Dialog } from '../components/UI'
import ShelterMap from '../components/ShelterMap'
import { need } from '../services/analytics'
import { find } from '../services/common'
import { localWeather } from '../services/weather'
import { ago } from '../utils/format'

function Alerts() {
  const { m } = useDemo()
  return (
    <Panel
      title="Critical alerts"
      icon={TriangleAlert}
      className="alerts"
      extra={<SeeAll to="/shelters?priority=Critical" />}
    >
      {m.critical.slice(0, 3).map((h) => (
        <Link key={h.id} className="alert-row" to={'/shelters?view=' + h.id}>
          <div className="alert-icon red">
            <House size={18} />
          </div>
          <div className="grow min-w-0">
            <strong>{h.name}</strong>
            <small>{h.location}</small>
          </div>
          <div className="shortage">
            <strong>{need(h)}</strong>
            <small>blankets short</small>
          </div>
          <ChevronRight size={15} />
        </Link>
      ))}
      {!m.critical.length && <Empty>No critical shortages</Empty>}
    </Panel>
  )
}
function Forecast() {
  const { s, live } = useDemo()
  const w = localWeather.forecast(s)[0]
  return (
    <Link to="/weather" className="panel forecast">
      <div className="flex items-center justify-between">
        <h2>Delhi weather</h2>
        <ArrowUpRight size={18} />
      </div>
      <div className="temp">
        <CloudSun size={36} />
        {w.temperature}°C<span>{w.risk} cold risk</span>
      </div>
      <div>
        Overnight low <b>{w.low}°C</b>
      </div>
      <small>
        {live
          ? (live.weather.source === live.weather.status
              ? live.weather.source
              : live.weather.source + ' · ' + live.weather.status) +
            (live.weather.source === 'Simulated' ? ' · Refresh for live data' : '')
          : 'Synthetic forecast'}
      </small>
    </Link>
  )
}
export default function Dashboard() {
  const { s, m, live } = useDemo()
  const [quick, setQuick] = useState(false)
  return (
    <>
      <Heading
        title="Command Center"
        subtitle={
          <>
            <MapPin size={15} /> Delhi NCR <span>·</span> Synthetic winter relief demo
          </>
        }
      >
        <button className="btn quick" onClick={() => setQuick(true)}>
          <Zap />
          Quick actions
          <ChevronDown />
        </button>
        <Link className="btn primary" to="/intake">
          <Plus />
          New request
        </Link>
      </Heading>
      {quick && (
        <Dialog title="Quick actions" close={() => setQuick(false)} compact>
          <div className="results">
            <Link to="/shelters?add=1">
              <HouseHeart />
              Add shelter
              <ChevronRight />
            </Link>
            <Link to="/inventory?add=1">
              <Package />
              Add inventory
              <ChevronRight />
            </Link>
            <Link to="/allocation">
              <Network />
              {live ? 'Plan supplies' : 'Review sample plan'}
              <ChevronRight />
            </Link>
            <Link to="/volunteers">
              <Truck />
              Claim delivery
              <ChevronRight />
            </Link>
          </div>
        </Dialog>
      )}
      <div className="metrics six">
        <Metric
          label="People in need"
          value={m.demand}
          icon={UsersRound}
          color="orange"
          to="/shelters"
        />
        <Metric
          label="Available blankets"
          value={m.available}
          icon={PackageOpen}
          color="green"
          to="/inventory"
        />
        <Metric
          label="Blanket shortage"
          value={m.gap}
          icon={TriangleAlert}
          color="red"
          to="/allocation"
        />
        <Metric
          label="Active shelters"
          value={s.shelters.length}
          icon={HouseHeart}
          color="blue"
          to="/shelters"
        />
        <Metric
          label="Volunteers"
          value={s.volunteers.length}
          icon={HandHeart}
          color="violet"
          to="/volunteers"
        />
        <Metric
          label="Critical shelters"
          value={m.critical.length}
          icon={Siren}
          color="red"
          to="/shelters?priority=Critical"
        />
      </div>
      <div className="dashboard-grid">
        <ShelterMap />
        <div className="alert-stack">
          <Alerts />
          <Forecast />
        </div>
      </div>
      <ProgressStrip />
      {live &&
        live.deliveries.some((d) =>
          ['Awaiting reassignment', 'Review required'].includes(d.status),
        ) && (
          <Link className="warning" to="/volunteers">
            <TriangleAlert size={18} />
            Coordinator review needed · Check waiting deliveries and custody exceptions
            <ArrowRight size={16} />
          </Link>
        )}
      <div className="dashboard-grid">
        <Panel
          title="Recent requests"
          icon={ListChecks}
          extra={<SeeAll to="/shelters?history=1" />}
        >
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Shelter</th>
                  <th>Requested supplies</th>
                  <th>Priority</th>
                  <th>Received</th>
                </tr>
              </thead>
              <tbody>
                {s.requests.slice(0, 5).map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Link to={'/shelters?view=' + r.shelterId}>
                        {find(s.shelters, r.shelterId).name}
                      </Link>
                    </td>
                    <td>
                      {r.items.map((i, k) => (
                        <div key={k}>
                          {i.quantity} {i.category.toLowerCase()}
                        </div>
                      ))}
                    </td>
                    <td>
                      <Badge value={r.urgency} />
                    </td>
                    <td>{ago(r.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!s.requests.length && <Empty>No requests yet</Empty>}
        </Panel>
        <Panel title="Inventory availability" icon={Package} extra={<SeeAll to="/inventory" />}>
          <div className="pad bars">
            {m.byCategory.map((row) => (
              <div key={row.category}>
                <div className="between">
                  <span>{row.category}</span>
                  <strong>
                    {row.remaining} <small className="inline">/ {row.total}</small>
                  </strong>
                </div>
                <progress value={row.remaining} max={row.total || 1} aria-label={row.category} />
              </div>
            ))}
          </div>
        </Panel>
      </div>
      <div className="grid gap-5 xl:grid-cols-3 md:grid-cols-2">
        <Panel title="Volunteer availability" icon={UserRound} extra={<SeeAll to="/volunteers" />}>
          <div className="pad space-y-4">
            {s.volunteers.map((v) => (
              <div key={v.id} className="between">
                {v.name}
                <Badge value={v.status} />
              </div>
            ))}
          </div>
        </Panel>
        <Panel
          title="Allocation status"
          icon={Network}
          extra={<SeeAll to="/allocation">{live ? 'View plan' : 'Sample plan'}</SeeAll>}
        >
          <div className="pad space-y-4">
            {(live
              ? [
                  'Planned',
                  'Reserved',
                  'Assigned',
                  'In Transit',
                  'Review required',
                  'Awaiting reassignment',
                  'Delivered',
                ]
              : ['Planned', 'Assigned', 'In Transit', 'Delivered']
            ).map((status) => (
              <div key={status} className="between">
                <Badge value={status} />
                <strong>
                  {s.allocations.filter((a) => a.status === status).length} deliveries
                </strong>
              </div>
            ))}
            <Link className="text-link" to="/analytics">
              Impact analytics <ArrowRight size={16} />
            </Link>
          </div>
        </Panel>
        <Panel title="Recent activity" icon={Activity}>
          <div className="timeline pad">
            {s.events.slice(0, 5).map((e) => (
              <div key={e.id}>
                <Clock3 size={14} />
                <span>
                  {e.message}
                  <small>{ago(e.createdAt)}</small>
                </span>
              </div>
            ))}
          </div>
        </Panel>
      </div>
      {live && <Assistant />}
      <Automation />
    </>
  )
}
