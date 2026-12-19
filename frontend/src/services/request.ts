import type { ReliefRequest, State } from '../types/domain'
import { now, uid } from '../utils/format'
import { find, log } from './common'
import { refreshStatus } from './shelter'
export const samples = {
  English:
    "We have 60 people in our shelter and only 25 blankets. We urgently need 35 additional blankets and 10 children's jackets.",
  Telugu: 'మా ఆశ్రయ కేంద్రంలో 60 మంది ఉన్నారు. మా దగ్గర 25 దుప్పట్లు మాత్రమే ఉన్నాయి. మాకు ఇంకా 35 దుప్పట్లు అవసరం.',
  Hindi: 'हमारे आश्रय केंद्र में 60 लोग हैं और केवल 25 कंबल हैं। हमें 35 अतिरिक्त कंबलों की आवश्यकता है।',
}
export type RequestInput = Omit<ReliefRequest, 'id' | 'status' | 'createdAt'> & {
  location: string
  originalMessage?: string
}
export function extract(message: string, selected: State['settings']['language']) {
  const language = (Object.keys(samples) as (keyof typeof samples)[]).find(
    (lang) => (selected === 'Auto Detect' || lang === selected) && samples[lang] === message.trim(),
  )
  if (!language) return null
  return {
    people: 60,
    existing: 25,
    language,
    urgency: language === 'English' ? 'Critical' : 'High',
    items:
      language === 'English'
        ? [
            { category: 'Blankets', quantity: 35 },
            { category: "Children's jackets", quantity: 10 },
          ]
        : [{ category: 'Blankets', quantity: 35 }],
  } satisfies Pick<ReliefRequest, 'language' | 'urgency' | 'people' | 'existing' | 'items'>
}
export function addRequest(s: State, { location, ...input }: RequestInput) {
  const h = find(s.shelters, input.shelterId)
  const quantity = input.items.find((i) => i.category === 'Blankets')?.quantity ?? 0
  if (quantity !== Math.max(0, input.people - input.existing))
    throw new Error('Blanket quantity must match the number of people without blankets.')
  if (h.children + h.elderly > input.people)
    throw new Error('Check the children and elderly counts in Shelter Network first.')
  for (const r of s.requests)
    if (r.shelterId === h.id && r.status === 'Open') r.status = 'Superseded'
  Object.assign(h, {
    location,
    residents: input.people,
    blankets: input.existing,
    priority: input.urgency,
  })
  refreshStatus(s, h)
  s.requests.unshift({ ...input, id: uid('REQ'), createdAt: now(), status: 'Open' })
  log(
    s,
    'Request',
    h.name +
      ' requested ' +
      input.items.map((i) => i.quantity + ' ' + i.category.toLowerCase()).join(', '),
  )
}
