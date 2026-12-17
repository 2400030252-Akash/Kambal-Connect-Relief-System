import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Plus,
  MapPin,
  LayoutGrid,
  List,
  Search,
  Pencil,
  History,
  HouseHeart,
  ArrowRight,
  ChevronRight,
} from 'lucide-react'
import { useDemo } from '../hooks/useDemo'
import {
  Heading,
  Panel,
  Dialog,
  Badge,
  Field,
  Options,
  Num,
  Empty,
  SubmitRow,
  tone,
} from '../components/UI'
import { priorities, reliefStates, type Shelter, type Priority } from '../types/domain'
import { matches, stamp } from '../utils/format'
import { need } from '../services/analytics'
import { find } from '../services/common'

function Edit({ h, close }: { h?: Shelter; close: () => void }) {
  const { send, live } = useDemo()
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const num = (key: string) => Number(f.get(key))
    if (
      await send(
        {
          type: 'shelter',
          data: {
            id: h?.id,
            name: String(f.get('name')),
            location: String(f.get('location')),
            priority: f.get('priority') as Priority,
            lat: num('lat'),
            lng: num('lng'),
            residents: num('residents'),
            blankets: num('blankets'),
            children: num('children'),
            elderly: num('elderly'),
          },
        },
        h ? 'Shelter updated' : 'Shelter added',
      )
    )
      close()
  }
  return (
    <Dialog title={h ? 'Edit shelter' : 'Add shelter'} close={close}>
      <form className="form-grid" onSubmit={submit}>
        <Field label="Shelter name" wide>
          <input
            required
            name="name"
            maxLength={100}
            defaultValue={h?.name}
            placeholder="Fictional shelter name"
          />
        </Field>
        <Field label="Location">
          <input
            required
            name="location"
            maxLength={100}
            defaultValue={h?.location}
            placeholder="Delhi neighbourhood"
          />
        </Field>
        <Field label={live ? 'Reported priority' : 'Priority'}>
          <select name="priority" defaultValue={h?.reportedPriority ?? h?.priority ?? 'Medium'}>
            <Options values={priorities} />
          </select>
        </Field>
        <Num label="Total residents" name="residents" value={h?.residents} />
        <Num label="Existing blankets" name="blankets" value={h?.blankets} />
        <Num label="Children" name="children" value={h?.children ?? 0} />
        <Num label="Elderly residents" name="elderly" value={h?.elderly ?? 0} />
        <Field label="Latitude">
          <input
            name="lat"
            type="number"
            required
            step="any"
            min="-85"
            max="85"
            defaultValue={h?.lat ?? 28.62}
          />
        </Field>
        <Field label="Longitude">
          <input
            name="lng"
            type="number"
            required
            step="any"
            min="-180"
            max="180"
            defaultValue={h?.lng ?? 77.22}
          />
        </Field>
        <small className="wide">
          Use synthetic locations only. Blanket need is calculated from residents minus blankets on
          site, with one blanket per person.
        </small>
        <SubmitRow label={h ? 'Save changes' : 'Add shelter'} close={close} />
      </form>
    </Dialog>
  )
}
function HistoryList({ id }: { id?: string }) {
  const { s } = useDemo()
  const rows = s.requests.filter((r) => !id || r.shelterId === id)
  return (
    <div className="results">
      {rows.map((r) => (
        <div key={r.id} className="items-start">
          <div>
            <strong>{id ? r.id : find(s.shelters, r.shelterId).name}</strong>
            <p>{r.items.map((i) => i.quantity + ' ' + i.category.toLowerCase()).join(' · ')}</p>
            <small>
              {r.language} · {stamp(r.createdAt)}
            </small>
            {r.notes && <p className="mt-1">{r.notes}</p>}
          </div>
          <Badge value={r.status} />
        </div>
      ))}
      {!rows.length && <Empty>No recorded requests</Empty>}
    </div>
  )
}
function Details({ h, close, edit }: { h: Shelter; close: () => void; edit: () => void }) {
  return (
    <Dialog title="Shelter details" close={close} drawer>
      <div className="space-y-5">
        <div className="between">
          <Badge value={h.priority} />
          <button className="btn" onClick={edit}>
            <Pencil />
            Edit shelter
          </button>
        </div>
        <div>
          <h2>{h.name}</h2>
          <p className="muted">
            {h.id} · {h.location}, Delhi
          </p>
          <small>
            Synthetic location · {h.lat}, {h.lng}
          </small>
        </div>
        <div className="detail-grid">
          {[
            ['Total residents', h.residents],
            ['People in need', need(h)],
            ['Existing blankets', h.blankets],
            ['Additional blankets', need(h)],
            ['Children', h.children],
            ['Elderly residents', h.elderly],
          ].map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
        <div className="between">
          <Badge value={h.status} />
          <small>Updated {stamp(h.updatedAt)}</small>
        </div>
        <Link className="text-link" to={'/intake?shelter=' + h.id}>
          Record a new request <ArrowRight size={16} />
        </Link>
        <h3>Request history</h3>
        <HistoryList id={h.id} />
      </div>
    </Dialog>
  )
}
export default function Shelters() {
  const { s } = useDemo()
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [list, setList] = useState(false)
  const priority = params.get('priority') ?? ''
  const [editing, setEdit] = useState(false)
  const h = s.shelters.find((h) => h.id === params.get('view'))
  function open(key?: string, value = '1') {
    setEdit(false)
    setParams({ ...(priority ? { priority } : {}), ...(key ? { [key]: value } : {}) })
  }
  const rows = s.shelters.filter(
    (h) =>
      matches(q, h.name, h.id, h.location) &&
      (!status || h.status === status) &&
      (!priority || (h.priority === priority && (priority !== 'Critical' || need(h) > 0))),
  )
  return (
    <>
      <Heading
        title="Shelter Network"
        subtitle={s.shelters.length + ' shelters in Delhi NCR · Synthetic locations'}
      >
        <button className="btn" onClick={() => open('history')}>
          <History />
          Requests
        </button>
        <button className="btn primary" onClick={() => open('add')}>
          <Plus />
          Add shelter
        </button>
      </Heading>
      <div className="toolbar">
        <label className="search-field">
          <Search />
          <input
            type="search"
            aria-label="Search shelters"
            placeholder="Search shelters…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <select
          aria-label="Filter priority"
          value={priority}
          onChange={(e) => setParams(e.target.value ? { priority: e.target.value } : {})}
        >
          <option value="">All priorities</option>
          <Options values={priorities} />
        </select>
        <select
          aria-label="Filter status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">All statuses</option>
          <Options values={reliefStates} />
        </select>
        <div className="segmented">
          <button aria-label="Card view" aria-pressed={!list} onClick={() => setList(false)}>
            <LayoutGrid />
          </button>
          <button aria-label="Table view" aria-pressed={list} onClick={() => setList(true)}>
            <List />
          </button>
        </div>
      </div>
      {!rows.length ? (
        <Empty>No shelters match these filters.</Empty>
      ) : list ? (
        <Panel title="Shelters" icon={HouseHeart}>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  {[
                    'Shelter',
                    'Priority',
                    'Residents',
                    'On site',
                    'Needed',
                    'Status',
                    'Updated',
                    '',
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((h) => (
                  <tr key={h.id}>
                    <td>
                      <button className="font-semibold" onClick={() => open('view', h.id)}>
                        {h.name}
                      </button>
                      <small>
                        {h.id} · {h.location}
                      </small>
                    </td>
                    <td>
                      <Badge value={h.priority} />
                    </td>
                    <td>{h.residents}</td>
                    <td>{h.blankets}</td>
                    <td>{need(h)}</td>
                    <td>
                      <Badge value={h.status} />
                    </td>
                    <td>{stamp(h.updatedAt)}</td>
                    <td>
                      <button
                        className="icon-btn"
                        aria-label={'View ' + h.name}
                        onClick={() => open('view', h.id)}
                      >
                        <ChevronRight />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : (
        <div className="card-grid">
          {rows.map((h) => (
            <button key={h.id} className="panel entity" onClick={() => open('view', h.id)}>
              <div className="between">
                <span className={'tile ' + tone(h.priority)}>
                  <HouseHeart />
                </span>
                <Badge value={h.priority} />
              </div>
              <h2>{h.name}</h2>
              <div className="subtitle">
                <MapPin size={14} />
                {h.location} · {h.id}
              </div>
              <div className="counts">
                <div>
                  <strong>{h.residents}</strong>
                  <small>Residents</small>
                </div>
                <div>
                  <strong>{h.blankets}</strong>
                  <small>Blankets</small>
                </div>
                <div>
                  <strong className="danger">{need(h)}</strong>
                  <small>Needed</small>
                </div>
              </div>
              <div className="between">
                <Badge value={h.status} />
                <small>{stamp(h.updatedAt)}</small>
              </div>
            </button>
          ))}
        </div>
      )}
      {params.has('add') || editing ? (
        <Edit h={h} close={() => open()} />
      ) : h ? (
        <Details h={h} edit={() => setEdit(true)} close={() => open()} />
      ) : (
        params.has('history') && (
          <Dialog title="Relief requests" close={() => open()} drawer>
            <HistoryList />
          </Dialog>
        )
      )}
    </>
  )
}
