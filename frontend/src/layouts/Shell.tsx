import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import {
  LayoutDashboard,
  Sparkles,
  HouseHeart,
  Package,
  Network,
  UsersRound,
  CloudSun,
  ChartNoAxesCombined,
  Settings,
  Bell,
  Search,
  PanelLeft,
  Menu,
  ChevronDown,
  ChevronRight,
  Clock3,
  CalendarDays,
  TriangleAlert,
  Activity,
} from 'lucide-react'
import { offline } from '../services/api'
import { cloudSignIn, signOut } from '../services/auth'
import { useDemo } from '../hooks/useDemo'
import { dateFormat, initials, matches, ago } from '../utils/format'
import { Dialog, Empty } from '../components/UI'
import { need } from '../services/analytics'

export const routes = [
  ['Command Center', '/', LayoutDashboard],
  ['AI Request Intake', '/intake', Sparkles],
  ['Shelter Network', '/shelters', HouseHeart],
  ['Inventory Hub', '/inventory', Package],
  ['Smart Allocation', '/allocation', Network],
  ['Volunteer Operations', '/volunteers', UsersRound],
  ['Weather Intelligence', '/weather', CloudSun],
  ['Impact Analytics', '/analytics', ChartNoAxesCombined],
  ['Settings', '/settings', Settings],
] as const
function Sidebar({ close }: { close: () => void }) {
  return (
    <>
      <Link className="brand" aria-label="Kambal Connect home" to="/" onClick={close}>
        <img src="/logo.svg" alt="" />
        <span>
          Kambal <b>Connect</b>
        </span>
      </Link>
      <nav aria-label="Main">
        {routes.map(([label, path, Icon], index) => (
          <div key={path}>
            {[0, 6, 8].includes(index) && (
              <div className="nav-section">
                {index === 0 ? 'Operations' : index === 6 ? 'Insights' : 'System'}
              </div>
            )}
            <NavLink to={path} title={label} aria-label={label} end onClick={close}>
              <Icon size={19} />
              <span>{label}</span>
            </NavLink>
          </div>
        ))}
      </nav>
      <div className="side-end">
        <img src="/city.svg" alt="" />
        <p>
          Right Supplies. Right People.
          <br />
          <b>Right Time.</b>
        </p>
      </div>
    </>
  )
}
function Clock() {
  const [time, setTime] = useState(new Date())
  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 15000)
    return () => clearInterval(timer)
  }, [])
  return (
    <div className="clock">
      <CalendarDays size={16} />
      {dateFormat(time, { day: 'numeric', month: 'short', year: 'numeric' })}
      <i />
      <Clock3 size={16} />
      {dateFormat(time, { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase()} IST
    </div>
  )
}
function SearchBox({ close }: { close: () => void }) {
  const { s } = useDemo()
  const [q, setQ] = useState('')
  const rows = [
    ...routes.map(([label, to]) => [label, 'Page', to]),
    ...s.shelters.map((h) => [h.name, h.id + ' · ' + h.location, '/shelters?view=' + h.id]),
    ...s.inventory.map((i) => [
      i.category,
      i.id + ' · ' + s.warehouses.find((w) => w.id === i.warehouseId)?.name,
      '/inventory?q=' + i.id,
    ]),
    ...s.warehouses.map((w) => [w.name, w.location, '/inventory?q=' + encodeURIComponent(w.name)]),
    ...s.volunteers.map((v) => [v.name, v.id + ' · Volunteer', '/volunteers#' + v.id]),
    ...s.requests.map((r) => [
      r.id,
      'Request · ' + s.shelters.find((h) => h.id === r.shelterId)?.name,
      '/shelters?view=' + r.shelterId,
    ]),
    ...s.allocations
      .filter((a) => offline || a.planId)
      .map((a) => [a.id, 'Allocation · ' + a.status, '/allocation?view=' + a.id]),
  ].filter(([name, info]) => matches(q, name, info))
  return (
    <>
      <input
        type="search"
        autoFocus
        aria-label="Search records"
        placeholder="Search pages, names, items or IDs…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <div className="results">
        {rows.map(([name, info, to]) => (
          <Link key={name + info} to={to} onClick={close}>
            <div>
              <strong>{name}</strong>
              <small>{info}</small>
            </div>
            <ChevronRight size={16} />
          </Link>
        ))}
        {!rows.length && <Empty>No matching records</Empty>}
      </div>
    </>
  )
}
type Overlay = 'search' | 'profile' | 'notifications' | 'mobile'
export default function Shell() {
  const { s, m, live, guest, exitGuest, login } = useDemo()
  const { settings: p } = s
  const [collapsed, setCollapsed] = useState(false)
  const [overlay, show] = useState<Overlay | null>(null)
  const location = useLocation()
  function close() {
    show(null)
  }
  useEffect(() => {
    close()
    document.title =
      (routes.find((r) => r[1] === location.pathname)?.[0] ?? 'Dashboard') + ' · Kambal Connect'
    if (location.hash)
      document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'center' })
    else window.scrollTo(0, 0)
  }, [location])
  useEffect(() => {
    function shortcuts(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k' && !document.querySelector('dialog[open]')) {
        e.preventDefault()
        show('search')
      }
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', shortcuts)
    return () => window.removeEventListener('keydown', shortcuts)
  }, [])
  const alerts = p.alerts ? m.critical : []
  const events = p.activity
    ? s.events.filter((e) => e.name !== 'InventoryUpdated').slice(0, 10)
    : []
  return (
    <div className={'shell ' + (collapsed ? 'collapsed' : '')}>
      <a className="skip" href="#content">
        Skip to content
      </a>
      <aside className="sidebar">
        <Sidebar close={close} />
      </aside>
      {overlay === 'mobile' && (
        <Dialog title="Navigation" close={close}>
          <div className="mobile-nav">
            <Clock />
            <Sidebar close={close} />
          </div>
        </Dialog>
      )}
      <div className="workspace">
        <header>
          <button
            className="icon-btn desktop-toggle"
            aria-label="Toggle sidebar"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
          >
            <PanelLeft />
          </button>
          <button
            className="icon-btn mobile-toggle"
            aria-label="Open navigation"
            onClick={() => show('mobile')}
          >
            <Menu />
          </button>
          <button className="search-trigger" onClick={() => show('search')} aria-label="Search">
            <Search size={17} />
            <span>Search anything…</span>
            <kbd>Ctrl K</kbd>
          </button>
          <div className="spacer" />
          <Clock />
          <span className="demo">
            <i />
            {guest
              ? 'Guest preview'
              : offline
                ? 'Offline demo'
                : live?.mode === 'AWS'
                  ? 'AWS demo'
                  : 'SQLite demo'}
          </span>
          {guest && (
            <button className="btn primary small header-login" onClick={() => login()}>
              Coordinator Login
            </button>
          )}
          <button
            className="icon-btn bell"
            aria-label="Notifications"
            onClick={() => show('notifications')}
          >
            <Bell />
            {!!(alerts.length || events.length) && <i />}
          </button>
          <div className="profile-wrap">
            <button
              className="profile"
              aria-label="Coordinator menu"
              aria-expanded={overlay === 'profile'}
              onClick={() => show(overlay === 'profile' ? null : 'profile')}
            >
              <span className="avatar">{initials(p.coordinator)}</span>
              <span className="profile-name">
                {p.coordinator}
                <small>Coordinator</small>
              </span>
              <ChevronDown size={15} />
            </button>
            {overlay === 'profile' && (
              <>
                <button aria-label="Close profile" className="backdrop" onClick={close} />
                <div className="popover">
                  <strong>{p.coordinator}</strong>
                  <small>{p.organization}</small>
                  <Link to="/settings">
                    <Settings size={16} />
                    Profile & settings
                  </Link>
                  {cloudSignIn && !guest && (
                    <button
                      type="button"
                      className="popover-action"
                      onClick={() => {
                        close()
                        void signOut()
                      }}
                    >
                      Sign out
                    </button>
                  )}
                  {guest && (
                    <button
                      type="button"
                      className="popover-action"
                      onClick={() => {
                        close()
                        exitGuest()
                      }}
                    >
                      Back to overview
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </header>
        <main id="content">
          {guest && (
            <div className="guest-banner" role="note">
              <span>
                <strong>Read-only guest preview</strong> · Exploring synthetic Delhi NCR data.
                Changes are not saved to AWS.
              </span>
              <div className="actions">
                <button className="btn small" onClick={exitGuest}>
                  Overview
                </button>
                <button className="btn primary small" onClick={() => login()}>
                  Coordinator Login
                </button>
              </div>
            </div>
          )}
          <Outlet />
        </main>
      </div>
      {overlay === 'search' && (
        <Dialog title="Search Kambal Connect" close={close}>
          <SearchBox close={close} />
        </Dialog>
      )}
      {overlay === 'notifications' && (
        <Dialog title="Notifications" close={close} drawer>
          <div className="results">
            {p.alerts && live?.weather.advisory && (
              <Link to="/weather" onClick={close}>
                {live.weather.advisory}
              </Link>
            )}
            {alerts.map((h) => (
              <Link key={h.id} onClick={close} to={'/shelters?view=' + h.id}>
                <TriangleAlert className="danger" size={18} />
                <div>
                  <strong>{h.name}</strong>
                  <small>{need(h)} blankets needed · Critical</small>
                </div>
              </Link>
            ))}
            {events.map((e) => (
              <div key={e.id}>
                <Activity size={17} />
                <div>
                  {e.message}
                  <small>{ago(e.createdAt)}</small>
                </div>
              </div>
            ))}
            {!alerts.length && !events.length && <Empty>No notifications</Empty>}
          </div>
          <Link className="text-link" to="/settings">
            Notification preferences
            <ChevronRight size={16} />
          </Link>
        </Dialog>
      )}
    </div>
  )
}
