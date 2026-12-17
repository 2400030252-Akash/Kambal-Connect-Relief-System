import { useState } from 'react'
import { Settings2, Unplug, RotateCcw, Save } from 'lucide-react'
import { useDemo } from '../hooks/useDemo'
import { Heading, Panel, Dialog, Field, Options, Badge } from '../components/UI'
import { languages, type Settings as Profile } from '../types/domain'
export default function Settings() {
  const { s, send, live } = useDemo()
  const p = s.settings
  const [reset, confirmReset] = useState(false)
  return (
    <>
      <Heading title="Settings" subtitle="Coordinator preferences and demo environment" />
      <div className="split items-start">
        <Panel title="Organization profile" icon={Settings2}>
          <form
            className="pad space-y-5"
            key={s.seededAt}
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              void send(
                {
                  type: 'settings',
                  data: {
                    organization: String(f.get('organization')),
                    coordinator: String(f.get('coordinator')),
                    language: f.get('language') as Profile['language'],
                    alerts: f.has('alerts'),
                    activity: f.has('activity'),
                  },
                },
                'Preferences saved',
              )
            }}
          >
            <Field label="Organization">
              <input name="organization" required maxLength={100} defaultValue={p.organization} />
            </Field>
            <Field label="Coordinator name">
              <input name="coordinator" required maxLength={100} defaultValue={p.coordinator} />
            </Field>
            <Field label="Preferred intake language">
              <select name="language" defaultValue={p.language}>
                <Options values={['Auto Detect', ...languages]} />
              </select>
            </Field>
            <h3>Notification preferences</h3>
            <label className="check">
              <input type="checkbox" name="alerts" defaultChecked={p.alerts} />
              Critical shelter alerts
            </label>
            <label className="check">
              <input type="checkbox" name="activity" defaultChecked={p.activity} />
              Recent relief activity
            </label>
            <button className="btn primary">
              <Save />
              Save settings
            </button>
          </form>
        </Panel>
        <div className="space-y-5">
          <Panel title="Integrations" icon={Unplug}>
            <div className="pad space-y-4">
              {['Amazon Bedrock', 'DynamoDB', 'Lambda', 'EventBridge', 'Weather API'].map(
                (name) => (
                  <div className="between" key={name}>
                    {name}
                    <Badge value="Not connected" />
                  </div>
                ),
              )}
            </div>
          </Panel>
          <Panel title="Demo data" icon={RotateCcw}>
            <div className="pad space-y-4">
              <p>
                {live
                  ? 'Operations are stored in SQLite. Preferences stay in this browser.'
                  : 'Changes are stored in this browser.'}{' '}
                Use fictional records only.
              </p>
              <button className="btn danger" onClick={() => confirmReset(true)}>
                Reset demo data
              </button>
            </div>
          </Panel>
        </div>
      </div>
      {reset && (
        <Dialog title="Reset demo data?" compact close={() => confirmReset(false)}>
          <p>
            {live
              ? 'This replaces the shared SQLite demo for all coordinators, including all plans, requests and deliveries. It also resets your preferences.'
              : 'This replaces all local edits, deliveries, requests and preferences with the original scenario.'}
          </p>
          <div className="actions justify-end mt-5">
            <button className="btn" onClick={() => confirmReset(false)}>
              Cancel
            </button>
            <button
              className="btn primary"
              onClick={async () => {
                if (await send({ type: 'reset' }, 'Demo data restored')) confirmReset(false)
              }}
            >
              Confirm reset
            </button>
          </div>
        </Dialog>
      )}
    </>
  )
}
