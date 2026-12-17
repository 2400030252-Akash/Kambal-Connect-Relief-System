export const now = () => new Date().toISOString()
export const uid = (prefix: string) => prefix + '-' + crypto.randomUUID().slice(0, 8).toUpperCase()
export const dateFormat = (date: Date | string, options: Intl.DateTimeFormatOptions) =>
  new Date(date).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', ...options })
export const stamp = (date: string) =>
  dateFormat(date, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
export function ago(date: string) {
  const mins = Math.max(0, Math.floor((Date.now() - Date.parse(date)) / 60000))
  return mins < 1
    ? 'Just now'
    : mins < 60
      ? mins + ' min ago'
      : mins < 1440
        ? Math.floor(mins / 60) + ' hr ago'
        : stamp(date)
}
export const initials = (s: string) =>
  s
    .split(/\s+/)
    .slice(0, 2)
    .map((t) => t[0])
    .join('')
    .toUpperCase()
export const matches = (term: string, ...fields: string[]) =>
  fields.join(' ').toLowerCase().includes(term.toLowerCase().trim())
export const pct = (value: number, total: number) => (total ? Math.round((100 * value) / total) : 0)
