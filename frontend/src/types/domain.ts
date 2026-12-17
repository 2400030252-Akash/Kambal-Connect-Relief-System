import { z } from 'zod'

export const priorities = ['Critical', 'High', 'Medium', 'Low'] as const
export const categories = [
  'Blankets',
  'Winter jackets',
  "Children's jackets",
  'Socks',
  'Gloves',
  'Thermal clothing',
] as const
export const languages = ['English', 'Hindi', 'Telugu'] as const
export const reliefStates = ['Awaiting relief', 'In progress', 'Supplied'] as const
export const MAX = 1_000_000
const text = z.string().trim().min(1).max(100)
const count = z.int().min(0).max(MAX)
const positive = count.min(1)
const timestamp = z.iso.datetime({ offset: true })
const priority = z.enum(priorities)
const category = z.enum(categories)
const deliveryStates = ['Assigned', 'In Transit', 'Delivered'] as const
const record = { id: text, updatedAt: timestamp }

export const shelterSchema = z
  .object({
    ...record,
    name: text,
    location: text,
    lat: z.number().min(-85).max(85),
    lng: z.number().min(-180).max(180),
    residents: count,
    blankets: count,
    children: count,
    elderly: count,
    reportedPriority: priority.optional(),
    priority,
    status: z.enum(reliefStates),
  })
  .refine(
    (s) => s.children + s.elderly <= s.residents,
    'Children and elderly counts cannot exceed residents.',
  )
  .refine(
    (s) => (s.status === 'Supplied' ? s.blankets >= s.residents : s.blankets < s.residents),
    'Relief status does not match blanket need.',
  )
export const warehouseSchema = z.object({ id: text, name: text, location: text })
export const inventorySchema = z
  .object({
    ...record,
    warehouseId: text,
    category,
    onHand: count,
    reserved: count,
    delivered: count,
  })
  .refine((i) => i.reserved <= i.onHand, 'Reservations exceed stock.')
export const requestSchema = z
  .object({
    id: text,
    shelterId: text,
    people: count,
    existing: count,
    urgency: priority,
    language: z.enum(languages),
    items: z
      .array(z.object({ category, quantity: positive }))
      .min(1)
      .max(categories.length),
    notes: z.string().max(1000),
    status: z.enum(['Open', 'Superseded', 'Fulfilled']),
    createdAt: timestamp,
  })
  .refine(
    (r) => new Set(r.items.map((i) => i.category)).size === r.items.length,
    'Only one line per item is allowed.',
  )
export const volunteerSchema = z.object({
  id: text,
  name: text,
  contact: z.email(),
  capacity: positive,
  status: z.enum(['Available', ...deliveryStates, 'Unavailable']),
})
export const allocationSchema = z.object({
  ...record,
  shelterId: text,
  inventoryId: text,
  quantity: positive,
  status: z.enum([
    'Planned',
    'Reserved',
    'Awaiting reassignment',
    'Review required',
    ...deliveryStates,
  ]),
  planId: text.optional(),
  category: category.optional(),
  distance: z.number().optional(),
  sourceFree: count.optional(),
  suggestedId: text.optional(),
  reason: z.string().optional(),
  priorityOverride: priority.optional(),
  overrideReason: z.string().optional(),
  pinned: z.boolean().optional(),
})
export const deliverySchema = z.object({
  ...record,
  allocationId: text,
  volunteerId: text.nullable().transform((v) => v ?? ''),
  status: z.enum([
    ...deliveryStates,
    'Reserved',
    'Awaiting reassignment',
    'Review required',
    'Cancelled',
  ]),
})
export const eventSchema = z.object({
  id: text,
  createdAt: timestamp,
  type: z.enum(['Request', 'Inventory', 'Delivery', 'Shelter', 'Allocation']),
  message: z.string().min(1).max(1200),
  name: text.optional(),
})
export const forecastSchema = z
  .object({
    id: text,
    date: timestamp,
    temperature: z.number(),
    low: z.number(),
    high: z.number(),
    condition: text,
    risk: z.enum(['High', 'Moderate', 'Low']),
  })
  .refine((w) => w.low <= w.temperature && w.temperature <= w.high, 'Invalid forecast range.')
export const settingsSchema = z.object({
  coordinator: text,
  organization: text,
  language: z.enum(['Auto Detect', ...languages]),
  alerts: z.boolean(),
  activity: z.boolean(),
})

export const stateSchema = z
  .object({
    version: z.literal(1),
    seededAt: timestamp,
    settings: settingsSchema,
    shelters: z.array(shelterSchema),
    warehouses: z.array(warehouseSchema).min(1),
    inventory: z.array(inventorySchema),
    requests: z.array(requestSchema),
    volunteers: z.array(volunteerSchema),
    allocations: z.array(allocationSchema),
    deliveries: z.array(deliverySchema),
    events: z.array(eventSchema),
    forecasts: z.array(forecastSchema).length(3),
  })
  .superRefine((s, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message })
    for (const rows of [
      s.shelters,
      s.warehouses,
      s.inventory,
      s.requests,
      s.volunteers,
      s.allocations,
      s.deliveries,
      s.events,
      s.forecasts,
    ]) {
      if (new Set(rows.map((r) => r.id)).size !== rows.length)
        fail('Duplicate IDs in demo records.')
    }
    const busy = new Set<string>()
    const held = new Map<string, number>()
    const incoming = new Map<string, number>()
    for (const a of s.allocations) {
      const deliveries = s.deliveries.filter(
        (d) => d.allocationId === a.id && d.status !== 'Cancelled',
      )
      const delivery = deliveries[0]
      if (
        !s.shelters.some((h) => h.id === a.shelterId) ||
        !s.inventory.some((i) => i.id === a.inventoryId && i.category === 'Blankets')
      )
        fail('Missing shelter or blanket stock.')
      if (deliveries.length > 1 || (delivery?.status ?? 'Planned') !== a.status)
        fail('Inconsistent delivery state.')
      if (a.status === 'Assigned' || a.status === 'In Transit') {
        const v = s.volunteers.find((v) => v.id === delivery?.volunteerId)
        if (!v || busy.has(v.id) || v.status !== a.status || v.capacity < a.quantity)
          fail('Invalid volunteer assignment.')
        else busy.add(v.id)
        held.set(a.inventoryId, (held.get(a.inventoryId) ?? 0) + a.quantity)
        incoming.set(a.shelterId, (incoming.get(a.shelterId) ?? 0) + a.quantity)
      }
    }
    for (const h of s.shelters)
      if ((incoming.get(h.id) ?? 0) > Math.max(0, h.residents - h.blankets))
        fail('Cancel the outstanding delivery before reducing demand below its quantity.')
    for (const i of s.inventory) {
      if (!s.warehouses.some((w) => w.id === i.warehouseId)) fail('Unknown warehouse.')
      if (i.reserved < (held.get(i.id) ?? 0)) fail('Cannot release stock committed to a delivery.')
    }
    if (s.requests.some((r) => !s.shelters.some((h) => h.id === r.shelterId)))
      fail('Unknown request shelter.')
    if (
      s.deliveries.some(
        (d) =>
          !s.volunteers.some((v) => v.id === d.volunteerId) ||
          !s.allocations.some((a) => a.id === d.allocationId),
      )
    )
      fail('Orphaned delivery.')
  })
export type Shelter = z.infer<typeof shelterSchema>
export type Warehouse = z.infer<typeof warehouseSchema>
export type InventoryItem = z.infer<typeof inventorySchema>
export type ReliefRequest = z.infer<typeof requestSchema>
export type Volunteer = z.infer<typeof volunteerSchema>
export type Allocation = z.infer<typeof allocationSchema>
export type Delivery = z.infer<typeof deliverySchema>
export type ActivityEvent = z.infer<typeof eventSchema>
export type WeatherForecast = z.infer<typeof forecastSchema>
export type Settings = z.infer<typeof settingsSchema>
export type State = z.infer<typeof stateSchema>
export type Category = InventoryItem['category']
export type Priority = Shelter['priority']
