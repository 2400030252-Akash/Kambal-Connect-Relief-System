import {
  ArrowRight,
  CloudSun,
  Eye,
  Lock,
  Network,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react'

type Props = {
  onExplore: () => void
  onLogin: () => void
  notice?: string
}

const highlights = [
  {
    icon: Sparkles,
    title: 'Multilingual Intake & Human Review',
    text: 'Structured request previews in English, Hindi, and Telugu with mandatory coordinator confirmation before saving.',
  },
  {
    icon: Network,
    title: 'OR-Tools CP-SAT Optimization',
    text: 'Transparent 0–100 priority scoring and multi-warehouse allocation respecting stock, volunteer capacity, and trip limits.',
  },
  {
    icon: Zap,
    title: 'Atomic Claims & Async Replanning',
    text: 'DynamoDB TransactWriteItems prevents double-claiming (200/409). EventBridge reassigns cancelled trips in under 200 ms.',
  },
  {
    icon: CloudSun,
    title: 'Weather & Honest Impact Analytics',
    text: 'Open-Meteo overnight lows feed priority scoring. Only completed blanket deliveries count toward people covered.',
  },
]

const stats = [
  ['8', 'Synthetic shelters'],
  ['3', 'Supply depots'],
  ['5', 'Volunteers'],
  ['390', 'Initial blanket need'],
  ['300', 'Initial stock'],
  ['90', 'Projected gap'],
]

export default function Landing({ onExplore, onLogin, notice }: Props) {
  return (
    <div className="landing">
      <header className="landing-nav">
        <div className="landing-brand">
          <img src="/logo.svg" alt="" />
          <span>
            Kambal <b>Connect</b>
          </span>
        </div>
        <div className="actions">
          <button className="btn" onClick={onExplore}>
            <Eye size={16} />
            Explore Demo
          </button>
          <button className="btn primary" onClick={onLogin}>
            <Lock size={16} />
            Coordinator Login
          </button>
        </div>
      </header>

      <main className="landing-main">
        <section className="landing-hero">
          <div className="landing-copy">
            <span className="landing-pill">
              <ShieldCheck size={14} /> AWS Winter Hackathon · Serverless on ap-south-1
            </span>
            <h1>
              Right Supplies.
              <br />
              Right People.
              <br />
              <span>Right Time.</span>
            </h1>
            <p className="landing-lead">
              Kambal Connect helps winter relief coordinators turn multilingual shelter requests
              into fair, optimal warehouse reservations and resilient volunteer deliveries.
            </p>
            {notice && (
              <p className="warning" role="alert">
                {notice}
              </p>
            )}
            <div className="actions">
              <button className="btn primary landing-cta" onClick={onExplore}>
                <Eye size={17} />
                Explore Demo
                <ArrowRight size={16} />
              </button>
              <button className="btn landing-cta" onClick={onLogin}>
                <Lock size={17} />
                Coordinator Login
              </button>
            </div>
            <small className="landing-hint">
              <strong>Explore Demo</strong> opens a read-only preview using synthetic Delhi NCR
              data — no sign-in required. <strong>Coordinator Login</strong> uses Amazon Cognito
              PKCE to access live authenticated APIs and DynamoDB operations.
            </small>
          </div>
          <div className="landing-visual" aria-hidden="true">
            <img src="/forecast.svg" alt="" />
            <div className="landing-visual-stats">
              {stats.map(([value, label]) => (
                <div key={label}>
                  <strong>{value}</strong>
                  <span>{label}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="landing-grid" aria-label="Platform capabilities">
          {highlights.map(({ icon: Icon, title, text }) => (
            <div className="panel landing-card" key={title}>
              <span className="tile orange">
                <Icon size={20} />
              </span>
              <h2>{title}</h2>
              <p>{text}</p>
            </div>
          ))}
        </section>

        <footer className="landing-footer">
          <p>
            <strong>Architecture:</strong> AWS Amplify Hosting · Amazon Cognito (PKCE S256) · API
            Gateway HTTP API v2 (JWT) · AWS Lambda (FastAPI + OR-Tools CP-SAT) · DynamoDB
            (transactional outbox) · EventBridge · CloudWatch Logs.
          </p>
          <p>
            <strong>Disclosures:</strong> Synthetic Delhi NCR demonstration data only. Amazon
            Bedrock (<code>google.gemma-3-12b-it</code>) is configured in fallback mode (account
            inference quotas are 0 in <code>ap-south-1</code>). Amazon Transcribe is disabled.
            Weather forecasts default to simulated data until refreshed via Open-Meteo.
          </p>
        </footer>
      </main>
    </div>
  )
}
