import { useEffect, useRef, type ReactNode } from 'react'
import { ArrowUpRight, ChevronRight, Inbox, Info, X, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useDemo } from '../hooks/useDemo'
import { MAX } from '../types/domain'

export function Heading({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="heading">
      <div>
        <h1>{title}</h1>
        <div className="subtitle">{subtitle}</div>
      </div>
      {children && <div className="actions">{children}</div>}
    </div>
  )
}
export function Panel({
  title,
  icon: Icon,
  extra,
  children,
  className = '',
}: {
  title: string
  icon?: LucideIcon
  extra?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={'panel ' + className}>
      <div className="panel-head">
        <h2>
          {Icon && <Icon size={19} />}
          {title}
        </h2>
        {extra}
      </div>
      {children}
    </section>
  )
}
export function SeeAll({ to, children = 'View all' }: { to: string; children?: ReactNode }) {
  return (
    <Link to={to} className="text-link">
      {children}
      <ChevronRight size={15} />
    </Link>
  )
}
export function Note({ children }: { children: ReactNode }) {
  return (
    <div className="note">
      <Info size={17} />
      <div>{children}</div>
    </div>
  )
}
export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <Inbox size={22} />
      {children}
    </div>
  )
}
export const tone = (label: string) => {
  if (
    [
      'Critical',
      'High risk',
      'Unavailable',
      'Cancelled',
      'Review required',
      'Awaiting reassignment',
    ].includes(label)
  )
    return 'red'
  if (
    [
      'High',
      'Awaiting relief',
      'Open',
      'Assigned',
      'Moderate',
      'Simulated',
      'Configured · unverified',
      'Fallback mode',
      'Login required',
    ].includes(label)
  )
    return 'orange'
  if (
    [
      'Low',
      'Delivered',
      'Available',
      'Supplied',
      'Fulfilled',
      'Read verified',
      'Reassignment received',
      'Request verified',
    ].includes(label)
  )
    return 'green'
  if (['Medium', 'In Transit', 'In progress', 'Reserved', 'Read-only preview'].includes(label))
    return 'blue'
  return 'grey'
}
export function Badge({ value, color = tone(value) }: { value: string; color?: string }) {
  return (
    <span className={'badge ' + color}>
      <i />
      {value}
    </span>
  )
}
export function Metric({
  label,
  value,
  icon: Icon,
  color = 'blue',
  detail,
  to,
  danger = false,
}: {
  label: string
  value: string | number
  icon: LucideIcon
  color?: string
  detail?: string
  to?: string
  danger?: boolean
}) {
  const content = (
    <>
      <div className="metric-top">
        <span className={'tile ' + color}>
          <Icon size={21} />
        </span>
        {to && <ArrowUpRight size={15} />}
      </div>
      <strong className={danger ? 'danger' : undefined}>{value}</strong>
      <span>{label}</span>
      {detail && <small>{detail}</small>}
    </>
  )
  return to ? (
    <Link className="panel metric" to={to}>
      {content}
    </Link>
  ) : (
    <div className="panel metric">{content}</div>
  )
}
export function Dialog({
  title,
  close,
  children,
  drawer = false,
  compact = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  drawer?: boolean
  compact?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const { error, clear } = useDemo()
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => {
      el.close()
      clear()
    }
  }, [])
  return (
    <dialog
      aria-label={title}
      ref={ref}
      className={drawer ? 'drawer' : compact ? 'compact' : ''}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialog-inner">
        <div className="panel-head">
          <h2>{title}</h2>
          <button className="icon-btn" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        <div className="dialog-body">
          {children}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </div>
      </div>
    </dialog>
  )
}
export function Field({
  label,
  children,
  wide = false,
}: {
  label: string
  children: ReactNode
  wide?: boolean
}) {
  return (
    <label className={'field ' + (wide ? 'wide' : '')}>
      <span>{label}</span>
      {children}
    </label>
  )
}
export function Num({
  name,
  label,
  value,
  min = 0,
  max = MAX,
}: {
  name: string
  label: string
  value?: number
  min?: number
  max?: number
}) {
  return (
    <Field label={label}>
      <input required name={name} type="number" min={min} max={max} step={1} defaultValue={value} />
    </Field>
  )
}
export function Options({ values }: { values: readonly string[] }) {
  return values.map((x) => <option key={x}>{x}</option>)
}
export function SubmitRow({ close, label }: { close: () => void; label: string }) {
  return (
    <div className="wide actions justify-end mt-2">
      <button className="btn" type="button" onClick={close}>
        Cancel
      </button>
      <button className="btn primary">{label}</button>
    </div>
  )
}
