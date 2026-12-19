import { Voice } from '../components/Voice'
import { request } from '../services/api'
import { z } from 'zod'
import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  AudioLines,
  ClipboardCheck,
  Languages,
  MessageSquareText,
  Plus,
  Sparkles,
  Trash2,
  Send,
} from 'lucide-react'
import { useDemo } from '../hooks/useDemo'
import { Heading, Note, Panel, Field, Options, Num } from '../components/UI'
import {
  categories,
  languages,
  priorities,
  type Settings,
  type ReliefRequest,
  type Priority,
  type Category,
  MAX,
} from '../types/domain'
import { extract, samples } from '../services/request'

const extraction = z.object({
  model: z.string(),
  usage: z.object({ inputTokens: z.number().optional(), outputTokens: z.number().optional() }),
  original: z.string(),
  missingFields: z.array(z.string()),
  requiresConfirmation: z.literal(true),
  form: z.object({
    shelterName: z.string().nullable(),
    location: z.string().nullable(),
    people: z.number().int().nonnegative().nullable(),
    existing: z.number().int().nonnegative().nullable(),
    notes: z.string().nullable(),
    urgency: z.enum(priorities).nullable(),
    language: z.enum(languages),
    items: z.array(
      z.object({ category: z.enum(categories), quantity: z.number().int().positive() }),
    ),
  }),
})
type Language = Settings['language']
type Item = ReliefRequest['items'][number]
export default function Intake() {
  const { s, send, live } = useDemo()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [message, setMessage] = useState('')
  const [language, setLanguage] = useState<Language>(s.settings.language)
  const [audio, setAudio] = useState('')
  const [preview, setPreview] = useState<{
    people?: number
    existing?: number
    language: ReliefRequest['language']
    urgency?: Priority
  } | null>()
  const [result, setResult] = useState<z.infer<typeof extraction>>()
  const [loading, setLoading] = useState(false)
  const [issue, setIssue] = useState('')
  const extractionVersion = useRef(0)
  const enabled = live && live.integrations['Amazon Bedrock'] !== 'Disabled'
  const [id, setId] = useState(params.get('shelter') ?? '')
  const h = s.shelters.find((h) => h.id === id)
  const [items, setItems] = useState<Item[]>([])
  const [checked, setChecked] = useState(false)
  function reset() {
    extractionVersion.current += 1
    setLoading(false)
    setIssue('')
    setResult(undefined)
    setPreview(undefined)
    setChecked(false)
  }
  async function bedrock() {
    reset()
    const version = extractionVersion.current
    setLoading(true)
    try {
      const data = extraction.parse(await request('/ai/extract', 'POST', { message, language }))
      if (version !== extractionVersion.current) return
      const form = data.form
      setId(s.shelters.find((h) => h.name === form.shelterName)?.id ?? '')
      setResult(data)
      setItems(form.items.length ? form.items : [{ category: 'Blankets', quantity: 0 }])
      setPreview({
        people: form.people ?? undefined,
        existing: form.existing ?? undefined,
        language: form.language,
        urgency: form.urgency ?? undefined,
      })
    } catch (e) {
      if (version !== extractionVersion.current) return
      setIssue(e instanceof Error ? e.message : 'Extraction unavailable. Enter manually.')
    } finally {
      if (version === extractionVersion.current) setLoading(false)
    }
  }
  function review() {
    reset()
    const result = extract(message, language)
    setPreview(result)
    setItems(result?.items ?? [{ category: 'Blankets', quantity: 1 }])
    setChecked(false)
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!checked || !h) return
    const f = new FormData(e.currentTarget)
    if (
      await send(
        {
          type: 'request',
          data: {
            shelterId: h.id,
            ...(live && message.trim() ? { originalMessage: message } : {}),
            location: String(f.get('location')),
            people: Number(f.get('people')),
            existing: Number(f.get('existing')),
            items,
            urgency: f.get('urgency') as Priority,
            language: f.get('language') as ReliefRequest['language'],
            notes: String(f.get('notes')),
          },
        },
        'Request submitted · shelter needs updated',
      )
    )
      navigate('/')
  }
  return (
    <>
      <Heading
        title="AI Request Intake"
        subtitle="Review a shelter’s latest supply needs before saving."
      />
      <Note>
        {enabled
          ? 'Amazon Bedrock · ' +
            live.integrations['Amazon Bedrock'] +
            (live.integrations['Amazon Bedrock'] === 'Configured · unverified'
              ? ' (fallback mode: account inference quotas are 0 in ap-south-1). Use Extract request for labeled synthetic samples or Enter manually.'
              : ' · Review extracted facts before saving.')
          : 'Bedrock is disabled. Sample extraction uses local rules. You can also enter details manually.'}
      </Note>
      <div className="split items-start">
        <Panel title="Request message" icon={MessageSquareText}>
          <fieldset disabled={loading} className="pad space-y-5 min-w-0">
            <Field label="Language">
              <select
                value={language}
                onChange={(e) => {
                  setLanguage(e.target.value as Language)
                  reset()
                }}
              >
                <Options values={['Auto Detect', ...languages]} />
              </select>
            </Field>
            <Field label="Shelter message">
              <textarea
                rows={7}
                maxLength={1000}
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value)
                  reset()
                }}
                placeholder="Paste a request in English, Hindi or Telugu…"
              />
            </Field>
            <div>
              <h3 className="mb-2">Try a sample</h3>
              <div className="actions">
                {languages.map((l) => (
                  <button
                    className="btn small"
                    key={l}
                    onClick={() => {
                      setLanguage(l)
                      setMessage(samples[l])
                      reset()
                    }}
                  >
                    <Languages />
                    {l}
                  </button>
                ))}
              </div>
            </div>
            {live && live.integrations['Amazon Transcribe'] !== 'Disabled' ? (
              <Voice
                onText={(text) => {
                  reset()
                  setMessage(text)
                  setLanguage('Auto Detect')
                }}
              />
            ) : (
              <div className="upload">
                <label>
                  <AudioLines size={18} />
                  Optional audio
                  <input
                    type="file"
                    accept="audio/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (
                        file &&
                        (!file.type.startsWith('audio/') ||
                          file.size > 10 * 1024 * 1024 ||
                          !file.size)
                      ) {
                        e.target.value = ''
                        setAudio('Choose a non-empty audio file up to 10 MB.')
                      } else setAudio(file ? 'Selected locally. No file will be sent.' : '')
                    }}
                  />
                </label>
                <small role="status">
                  {audio} Amazon Transcribe is disabled on this account. Audio stays local and is
                  not uploaded.
                </small>
              </div>
            )}
            <div className="actions">
              {live && (
                <button
                  className="btn primary"
                  type="button"
                  disabled={!enabled || !message.trim() || loading}
                  onClick={bedrock}
                >
                  <Sparkles />
                  {loading ? 'Extracting…' : 'Extract with Amazon Bedrock'}
                </button>
              )}
              <button
                className={live ? 'btn' : 'btn primary'}
                disabled={!message.trim()}
                onClick={review}
              >
                <Sparkles />
                Extract request
              </button>
              <button
                className="btn"
                onClick={() => {
                  reset()
                  setPreview(null)
                  setItems([{ category: 'Blankets', quantity: 1 }])
                  setChecked(false)
                }}
              >
                Enter manually
              </button>
            </div>
          </fieldset>
        </Panel>
        <Panel title="Review & confirm" icon={ClipboardCheck}>
          {issue && (
            <div role="alert" className="warning">
              {issue}
            </div>
          )}
          {preview === undefined ? (
            <div className="placeholder">
              <div className="tile orange">
                <ClipboardCheck />
              </div>
              <h2>Structured request preview</h2>
              <p>
                Extract a sample or enter the details manually. You can edit every field before
                submitting.
              </p>
            </div>
          ) : (
            <form
              className="pad form-grid"
              key={JSON.stringify(preview)}
              onSubmit={submit}
              onChange={(e) => {
                if ((e.target as HTMLElement).getAttribute('name') !== 'confirmed')
                  setChecked(false)
              }}
            >
              {result ? (
                <div className="wide space-y-2">
                  <strong>Amazon Bedrock · {result.model}</strong>
                  <small>
                    {result.usage.inputTokens != null &&
                      result.usage.outputTokens != null &&
                      'Tokens · ' +
                        result.usage.inputTokens +
                        ' in / ' +
                        result.usage.outputTokens +
                        ' out'}
                  </small>
                  <p>{result.original}</p>
                  {result.form.shelterName && (
                    <small>Reported shelter · {result.form.shelterName}</small>
                  )}
                  {result.form.location && (
                    <small>Reported location · {result.form.location}</small>
                  )}
                  {!!result.missingFields.length && (
                    <div className="warning">
                      Please verify missing fields · {result.missingFields.join(', ')}
                    </div>
                  )}
                </div>
              ) : (
                preview && <small className="wide">Local sample · Rule-based extraction</small>
              )}
              {!preview && (
                <small className="wide">
                  Manual entry · Verify all quantities before submitting.
                </small>
              )}
              <Field label="Shelter name" wide>
                <select required value={h?.id ?? ''} onChange={(e) => setId(e.target.value)}>
                  <option value="">Select a shelter</option>
                  {s.shelters.map((shelter) => (
                    <option key={shelter.id} value={shelter.id}>
                      {shelter.name}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="wide">
                <Link className="text-link" to="/shelters?add=1">
                  Register a new shelter
                </Link>
              </div>
              <Field label="Location" wide>
                <input
                  required
                  key={id}
                  maxLength={100}
                  name="location"
                  defaultValue={h?.location ?? result?.form.location ?? ''}
                />
              </Field>
              <Num name="people" label="Number of people" value={preview?.people} />
              <Num name="existing" label="Existing blankets" value={preview?.existing} />
              <Field label="Urgency">
                <select
                  name="urgency"
                  required
                  defaultValue={preview?.urgency ?? (result ? '' : 'Medium')}
                >
                  {result && <option value="">Choose an urgency</option>}
                  <Options values={priorities} />
                </select>
              </Field>
              <Field label="Request language">
                <select
                  name="language"
                  defaultValue={
                    preview?.language ?? (language === 'Auto Detect' ? 'English' : language)
                  }
                >
                  <Options values={languages} />
                </select>
              </Field>
              {items.map((item, index) => (
                <div key={index} className="wide flex items-end gap-2">
                  <Field label="Required item">
                    <select
                      value={item.category}
                      onChange={(e) =>
                        setItems(
                          items.map((v, i) =>
                            i === index ? { ...v, category: e.target.value as Category } : v,
                          ),
                        )
                      }
                    >
                      <Options values={categories} />
                    </select>
                  </Field>
                  <Field label="Quantity">
                    <input
                      type="number"
                      required
                      min={1}
                      max={MAX}
                      value={item.quantity || ''}
                      onChange={(e) =>
                        setItems(
                          items.map((v, i) =>
                            i === index ? { ...v, quantity: Number(e.target.value) } : v,
                          ),
                        )
                      }
                    />
                  </Field>
                  <button
                    className="icon-btn mb-1"
                    type="button"
                    disabled={items.length === 1}
                    aria-label="Remove item"
                    onClick={() => {
                      setItems(items.filter((_, i) => index !== i))
                      setChecked(false)
                    }}
                  >
                    <Trash2 />
                  </button>
                </div>
              ))}
              {items.length < categories.length && (
                <button
                  className="text-link"
                  type="button"
                  onClick={() => {
                    setItems([
                      ...items,
                      {
                        category: categories.find((c) => !items.some((i) => i.category === c))!,
                        quantity: 1,
                      },
                    ])
                    setChecked(false)
                  }}
                >
                  <Plus size={16} />
                  Add item
                </button>
              )}
              <Field label="Additional notes" wide>
                <textarea
                  name="notes"
                  rows={2}
                  maxLength={1000}
                  defaultValue={result?.form.notes ?? (!preview ? message : '')}
                />
              </Field>
              <small className="wide">
                This replaces the shelter’s current request, resident count and blanket stock. Enter
                one blanket per resident without one.
              </small>
              <label className="check wide">
                <input
                  type="checkbox"
                  name="confirmed"
                  required
                  checked={checked}
                  onChange={(e) => setChecked(e.target.checked)}
                />
                I’ve reviewed and confirmed these details.
              </label>
              <button className="btn primary wide" disabled={!checked || !h}>
                <Send />
                Submit request
              </button>
            </form>
          )}
        </Panel>
      </div>
    </>
  )
}
