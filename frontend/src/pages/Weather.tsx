import { WeatherControls } from '../components/Intelligence'
import { Link } from 'react-router-dom'
import {
  CloudSun,
  CloudFog,
  Cloudy,
  ThermometerSnowflake,
  ClipboardCheck,
  Package,
  HouseHeart,
} from 'lucide-react'
import { useDemo } from '../hooks/useDemo'
import { Heading, Note, Badge, Panel, Empty, SeeAll } from '../components/UI'
import { localWeather } from '../services/weather'
import { need } from '../services/analytics'
import { dateFormat } from '../utils/format'
export default function Weather() {
  const { s, m, live } = useDemo()
  const forecast = localWeather.forecast(s)
  const w = forecast[0]
  const attention = s.shelters.filter(
    (h) => need(h) > 0 && ['Critical', 'High'].includes(h.priority),
  )
  return (
    <>
      <Heading title="Weather Intelligence" subtitle="Delhi NCR · Winter preparedness" />
      {live ? (
        <WeatherControls live={live} />
      ) : (
        <Note>Synthetic three-day forecast for the demo scenario. Simulated conditions only.</Note>
      )}
      <div className="panel forecast weather-hero">
        <h2>
          <CloudSun />
          Delhi · {w.condition}
        </h2>
        <div className="temp">
          {w.temperature}°C <span>{w.risk} cold risk</span>
        </div>
        <p>
          Daily low <b>{w.low}°C</b> · Daytime high <b>{w.high}°C</b>
        </p>
      </div>
      <div className="grid sm:grid-cols-3 gap-4">
        {forecast.map((day, i) => {
          const Icon = [Cloudy, CloudFog, CloudSun][i]
          return (
            <div className="panel pad" key={day.id}>
              <div className="between">
                <h3>
                  {dateFormat(day.date, { weekday: 'short', month: 'short', day: 'numeric' })}
                </h3>
                <Badge value={day.risk + ' risk'} color={day.risk === 'High' ? 'red' : 'orange'} />
              </div>
              <div className="flex items-center gap-3 mt-4">
                <Icon className="text-sky-600" size={30} />
                <div>
                  {day.condition}
                  <small>
                    Low {day.low}°C · High {day.high}°C
                  </small>
                </div>
              </div>
            </div>
          )
        })}
      </div>
      <div className="split">
        <Panel title="Shelters needing attention" icon={HouseHeart}>
          <div className="pad space-y-4">
            {attention.map((h) => (
              <Link className="between" to={'/shelters?view=' + h.id} key={h.id}>
                <div>
                  <strong>{h.name}</strong>
                  <small>{need(h)} blankets needed</small>
                </div>
                <Badge value={h.priority} />
              </Link>
            ))}
            {!attention.length && <Empty>No high or critical shortages</Empty>}
          </div>
        </Panel>
        <div className="space-y-5">
          <Panel title="Preparedness checklist" icon={ClipboardCheck}>
            <div className="pad space-y-3">
              <p>Confirm overnight resident counts with {attention.length} priority shelters.</p>
              <p>Check pickup windows with {m.readyCount} available volunteers before dispatch.</p>
              <p>Review children’s clothing and thermal supplies with shelter coordinators.</p>
            </div>
          </Panel>
          <Panel
            title="Potential shortages"
            icon={ThermometerSnowflake}
            extra={<SeeAll to="/inventory">Inventory</SeeAll>}
          >
            <div className="pad">
              {m.byCategory
                .filter((i) => i.shortage > 0)
                .map((i) => (
                  <div className="warning" key={i.category}>
                    <Package size={18} />
                    {i.category} · {i.shortage} short
                  </div>
                ))}
              {!m.byCategory.some((i) => i.shortage) && <p>No known stock shortages</p>}
            </div>
          </Panel>
        </div>
      </div>
    </>
  )
}
