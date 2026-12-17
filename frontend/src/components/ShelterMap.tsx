import { useEffect, useState } from 'react'
import {
  MapContainer,
  Marker,
  Popup,
  TileLayer,
  useMap,
  ImageOverlay,
  ZoomControl,
} from 'react-leaflet'
import { divIcon, latLngBounds } from 'leaflet'
import { Crosshair, Expand, Layers, MapPin } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useDemo } from '../hooks/useDemo'
import { priorities, type Shelter } from '../types/domain'
import { need } from '../services/analytics'
import { Panel, Badge, tone, Dialog } from './UI'

function pins(shelters: Shelter[]) {
  return latLngBounds(shelters.map((h) => [h.lat, h.lng] as [number, number]))
}
function Viewport({ shelters }: { shelters: Shelter[] }) {
  const { live } = useDemo()
  const map = useMap()
  const [offline, setOffline] = useState(false)
  const [showBase, toggle] = useState(true)
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      map.invalidateSize()
      fit()
    })
    observer.observe(map.getContainer())
    return () => observer.disconnect()
  }, [map, shelters])
  function fit() {
    if (shelters.length)
      map.fitBounds(pins(shelters), {
        paddingTopLeft: [46, 56],
        paddingBottomRight: [62, 34],
        maxZoom: 13,
        animate: false,
      })
  }
  return (
    <>
      <ImageOverlay
        bounds={[
          [28.395, 76.84],
          [28.845, 77.6],
        ]}
        url="/delhi.svg"
        pane="tilePane"
        zIndex={0}
      />
      {!offline && showBase && (
        <TileLayer
          zIndex={1}
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
          eventHandlers={{ tileerror: () => setOffline(true) }}
        />
      )}
      <ZoomControl position="bottomright" />
      <div className="map-tools" onDoubleClick={(e) => e.stopPropagation()}>
        <button title="Fit all shelters" aria-label="Fit all shelters" onClick={fit}>
          <Crosshair size={18} />
        </button>
        <button
          title="Toggle street map"
          aria-label="Toggle street map"
          aria-pressed={showBase && !offline}
          onClick={() => {
            toggle(!showBase || offline)
            setOffline(false)
          }}
        >
          <Layers size={18} />
        </button>
      </div>
      {(!showBase || offline) && (
        <button
          className="map-offline"
          onClick={() => {
            toggle(true)
            setOffline(false)
          }}
        >
          Schematic · {offline ? 'Retry tiles' : 'Show streets'}
        </button>
      )}
      {shelters.map((h) => (
        <Marker
          key={h.id}
          position={[h.lat, h.lng]}
          title={h.name}
          alt={h.name}
          icon={divIcon({
            className: 'pin ' + tone(h.priority),
            iconSize: [34, 42],
            iconAnchor: [17, 40],
            popupAnchor: [0, -34],
            html: '<svg viewBox="0 0 36 43" aria-hidden="true"><path d="M18 41C11 33 2 26 2 18a16 16 0 1132 0c0 8-9 16-16 23Z" fill="currentColor" stroke="white" stroke-width="2.5"/><path d="M10 17 18 10 26 17V25H20V20H16V25H10Z" fill="white"/></svg>',
          })}
        >
          <Popup autoPanPadding={[12, 12]}>
            <div className="map-popup">
              <strong>{h.name}</strong>
              <small>{h.location}, Delhi</small>
              <Badge value={h.priority} />
              {live &&
                live.allocations
                  .filter(
                    (a) =>
                      a.shelterId === h.id &&
                      [
                        'Assigned',
                        'In Transit',
                        'Review required',
                        'Awaiting reassignment',
                      ].includes(a.status),
                  )
                  .map((a) => (
                    <small key={a.id}>
                      {a.status} ·{' '}
                      {live.volunteers.find(
                        (v) => v.id === live.deliveries.find((d) => d.id === a.id)?.volunteerId,
                      )?.name ?? 'Needs volunteer'}
                    </small>
                  ))}
              <div>
                People requiring blankets <b>{need(h)}</b>
              </div>
              <div>
                Blankets on site <b>{h.blankets}</b>
              </div>
              <div>
                Current shortage <b>{need(h)}</b>
              </div>
              <Link to={'/shelters?view=' + h.id}>View shelter details →</Link>
            </div>
          </Popup>
        </Marker>
      ))}
    </>
  )
}
function MapView() {
  const { s } = useDemo()
  return (
    <>
      <MapContainer
        className="shelter-map"
        zoomControl={false}
        center={[28.62, 77.221]}
        zoom={11}
        minZoom={9}
        maxZoom={17}
        zoomSnap={0.1}
        scrollWheelZoom={false}
      >
        <Viewport shelters={s.shelters} />
      </MapContainer>
      <div className="legend">
        {priorities.map((p) => (
          <span key={p} className={tone(p)}>
            <i />
            {p}
          </span>
        ))}
        <small>Synthetic locations</small>
      </div>
    </>
  )
}
export default function ShelterMap() {
  const [expanded, setExpanded] = useState(false)
  return (
    <Panel
      title="Shelter map"
      icon={MapPin}
      className="map-card"
      extra={
        <div className="flex items-center gap-3">
          <span className="map-region">Delhi NCR</span>
          <button className="icon-btn" onClick={() => setExpanded(true)} aria-label="Expand map">
            <Expand size={17} />
          </button>
        </div>
      }
    >
      <MapView />
      {expanded && (
        <Dialog title="Shelter map · Delhi NCR" close={() => setExpanded(false)}>
          <MapView />
        </Dialog>
      )}
    </Panel>
  )
}
