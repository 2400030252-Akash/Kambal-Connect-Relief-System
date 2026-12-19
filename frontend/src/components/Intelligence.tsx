import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Sparkles, Send, CloudSun } from 'lucide-react'
import { request, type Snapshot } from '../services/api'
import { languages } from '../types/domain'
import { Panel, Field, Options } from './UI'

type Answer = { text: string; source: string; model?: string }
export function Assistant({ allocationId }: { allocationId?: string }) {
  const [question, setQuestion] = useState('')
  const [language, setLanguage] = useState('English')
  const action = useMutation({
    mutationFn: (): Promise<Answer> =>
      allocationId
        ? request('/ai/explain', 'POST', { allocationId, language })
        : request('/ai/ask', 'POST', { question }),
  })
  const result = action.data
  const body = (
    <div className="space-y-3">
      <div className="flex items-end gap-2">
        <div className="min-w-0 grow">
          {allocationId ? (
            <Field label="Summary language">
              <select
                value={language}
                onChange={(e) => {
                  setLanguage(e.target.value)
                  action.reset()
                }}
              >
                <Options values={languages} />
              </select>
            </Field>
          ) : (
            <Field label="Ask about current relief operations">
              <input
                value={question}
                maxLength={300}
                placeholder="How many blankets are available?"
                onChange={(e) => {
                  setQuestion(e.target.value)
                  action.reset()
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && question.trim().length > 1 && !action.isPending) {
                    e.preventDefault()
                    action.mutate()
                  }
                }}
              />
            </Field>
          )}
        </div>
        <button
          type="button"
          className="btn"
          disabled={action.isPending || (!allocationId && question.trim().length < 2)}
          onClick={() => action.mutate()}
        >
          <Send />
          {action.isPending ? 'Checking…' : allocationId ? 'Summarize' : 'Ask'}
        </button>
      </div>
      {result && (
        <div role="status">
          <p>{result.text}</p>
          <small>
            {result.model ? 'Bedrock selected verified facts · ' + result.model : result.source} ·
            Read only
          </small>
        </div>
      )}
      {action.error && <small role="alert">{action.error.message}</small>}
    </div>
  )
  return allocationId ? (
    body
  ) : (
    <Panel title="Ask Kambal" icon={Sparkles}>
      <div className="pad">{body}</div>
    </Panel>
  )
}

type Proposal = {
  source: string
  revision: number
  threshold: number
  rows: {
    shelter: string
    gap: number
    vulnerable: number
    low: number
    extra: number
    moves: { depot: string; units: number; km: number }[]
  }[]
}
export function WeatherControls({ live }: { live: Snapshot }) {
  const [simulate, setSimulate] = useState(false)
  const [preview, setPreview] = useState<Proposal>()
  const client = useQueryClient()
  const action = useMutation({
    mutationFn: async (kind: 'refresh' | 'prepare' | 'confirm') => {
      if (kind === 'refresh') {
        setPreview(undefined)
        const result = await request('/weather/refresh', 'POST')
        return result.error || 'Forecast · ' + result.status
      }
      const data = await request(
        '/weather/prepare',
        'POST',
        { simulate, confirm: kind === 'confirm' },
        preview?.revision,
      )
      if (kind === 'prepare') {
        setPreview(data)
        return ''
      }
      setPreview(undefined)
      return 'Review recorded. No stock reserved or dispatched.'
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['demo'] }),
  })
  const w = live.weather
  return (
    <Panel title="Cold-weather preparedness" icon={CloudSun}>
      <div className="pad space-y-3">
        <p>
          {w.source === w.status ? w.source : w.source + ' · ' + w.status}
          {w.source === 'Simulated' && !w.updatedAt ? ' · Refresh for live Open-Meteo data' : ''}
          {w.updatedAt && ' · Updated ' + new Date(w.updatedAt).toLocaleString()}
        </p>
        {w.error && <small role="alert">{w.error}</small>}
        <small>
          Project threshold ≤ {w.threshold}°C. This is a planning aid, not an official weather
          warning. Buffer estimate · one blanket per ten vulnerable residents, rounded up. Known
          demand has first claim on stock.
        </small>
        <div className="actions">
          <button
            className="btn"
            disabled={action.isPending}
            onClick={() => action.mutate('refresh')}
          >
            Refresh weather
          </button>
          <button
            className="btn primary"
            disabled={action.isPending}
            onClick={() => action.mutate('prepare')}
          >
            Generate preparedness plan
          </button>
          <label className="check">
            <input
              type="checkbox"
              disabled={action.isPending}
              checked={simulate}
              onChange={(e) => {
                setSimulate(e.target.checked)
                setPreview(undefined)
                action.reset()
              }}
            />
            Simulate 3°C cold wave
          </label>
        </div>
        <div role="status">
          {action.isPending ? 'Checking…' : action.error?.message || action.data}
        </div>
        {preview && (
          <div className="space-y-3">
            <h3>{preview.source} · Proposal only</h3>
            {!preview.rows.length && <small>No shelters meet the threshold.</small>}
            {preview.rows.map((r) => (
              <div className="between" key={r.shelter}>
                <span>
                  {r.shelter} · {r.low}°C
                  <small>
                    {r.gap} uncommitted needs · {r.vulnerable} vulnerable residents
                  </small>
                </span>
                <span>
                  +{r.extra} estimated
                  <small>
                    {r.moves
                      .map(
                        (m) => m.depot + ' · ' + m.units + ' units · ' + m.km + ' km straight-line',
                      )
                      .join(', ') || 'No surplus available'}
                  </small>
                </span>
              </div>
            ))}
            {!!preview.rows.length && (
              <button
                disabled={action.isPending || live.revision !== preview.revision}
                className="btn"
                onClick={() => action.mutate('confirm')}
              >
                {live.revision === preview.revision
                  ? 'Confirm review only'
                  : 'Generate again · records changed'}
              </button>
            )}
          </div>
        )}
        {!!Object.keys(w.sites).length && (
          <details>
            <summary>Shelter forecasts and wind</summary>
            {live.shelters.map((h) => {
              const site = w.sites[h.id]
              return site ? (
                <p key={h.id}>
                  {h.name} · {site.temperature}°C · wind {site.wind} km/h · overnight{' '}
                  {site.overnight}°C
                  <small>
                    {site.observed} · Daily lows {site.days.map((d) => d.low + '°C').join(' / ')}
                  </small>
                </p>
              ) : null
            })}
          </details>
        )}
        <small>
          Weather data by{' '}
          <a
            className="text-link"
            style={{ display: 'inline-flex', verticalAlign: 'baseline' }}
            href="https://open-meteo.com/"
            target="_blank"
            rel="noreferrer"
          >
            Open-Meteo
          </a>{' '}
          when refreshed.
        </small>
      </div>
    </Panel>
  )
}
