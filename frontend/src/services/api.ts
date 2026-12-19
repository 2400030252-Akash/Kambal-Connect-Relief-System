import { clearSession, cloudSignIn, token } from './auth'
import { z } from 'zod'
import {
  stateSchema,
  settingsSchema,
  priorities,
  categories,
  shelterSchema,
  type State,
  type Priority,
  type Category,
} from '../types/domain'
import type { Command } from './gateway'

export const offline = import.meta.env.MODE === 'offline'
const base =
  (import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000') +
  '/api'
const preferences = 'kambal.preferences.v2'
const factorSchema = z.object({
  shortage: z.number().nullable(),
  vulnerability: z.number().nullable(),
  temperature: z.number().nullable(),
  waiting: z.number().nullable(),
})
const scoreSchema = z.object({
  score: z.number(),
  priority: z.enum(priorities),
  inputs: factorSchema,
  factors: factorSchema,
  points: factorSchema,
  missing: z.array(z.string()),
})
const scores = z.record(z.string(), scoreSchema)
const planSchema = z.object({
  id: z.string(),
  status: z.enum(['Draft', 'Confirmed', 'In Progress', 'Completed', 'Cancelled']),
  createdAt: z.string(),
  modified: z.boolean().optional(),
  freeByItem: z.record(z.string(), z.number()).optional(),
  eligibleCount: z.number().optional(),
  tripLimit: z.number().optional(),
  scores,
  solver: z.string(),
  weatherSource: z.string().optional(),
  weights: factorSchema,
  needs: z.array(
    z.object({
      shelterId: z.string(),
      category: z.enum(categories),
      quantity: z.number(),
      allocated: z.number(),
      unmet: z.number(),
    }),
  ),
})
const replan = z.object({
  id: z.string(),
  trigger: z.string().optional(),
  createdAt: z.string(),
  result: z.string(),
  reason: z.string(),
  deliveryId: z.string().optional(),
  originalId: z.string().optional(),
  replacementId: z.string().nullish(),
})
const n = z.number().nonnegative()
const apiSchema = z.object({
  ...stateSchema.shape,
  revision: n,
  mode: z.enum(['LOCAL', 'AWS']),
  pending: z.array(z.string()),
  integrations: z.record(z.string(), z.string()),
  resetEnabled: z.boolean(),
  weather: z.object({
    source: z.string(),
    updatedAt: z.string().optional(),
    error: z.string().optional(),
    threshold: z.number(),
    status: z.string(),
    advisory: z.string().optional(),
    sites: z.record(
      z.string(),
      z.object({
        temperature: z.number(),
        overnight: z.number(),
        wind: z.number(),
        observed: z.string(),
        days: z.array(z.object({ low: z.number() })),
      }),
    ),
  }),
  scores,
  plans: z.array(planSchema),
  replans: z.array(replan),
  metrics: z.object({
    demand: n,
    available: n,
    gap: n,
    planned: n,
    inProgress: n,
    unplanned: n,
    blanketReserved: n,
    covered: n,
    stock: n,
    reserved: n,
    distributed: n,
    readyCount: n,
    completion: n,
    completionCount: n,
    jobCount: n,
    participation: n,
    reached: n,
    utilization: n,
    activeCount: n,
    replanSuccess: n,
    successes: n,
    attempts: n,
    critical: z.array(shelterSchema),
    byCategory: z.array(
      z.object({
        category: z.enum(categories),
        total: n,
        remaining: n,
        requested: n,
        shortage: n,
        demand: n,
        confirmed: n,
        planned: n,
        delivered: n,
        unplanned: n,
      }),
    ),
  }),
})
export type Snapshot = z.infer<typeof apiSchema>
export type Plan = z.infer<typeof planSchema>
export type Score = z.infer<typeof scoreSchema>
export type LiveCommand =
  | { type: 'generate'; categories?: Category[]; weights?: Record<string, number> }
  | { type: 'confirm'; id: string }
  | { type: 'cancelPlan'; id: string; reason: string }
  | {
      type: 'adjust'
      id: string
      allocationId: string
      quantity?: number
      inventoryId?: string
      volunteerId?: string | null
      priority?: Priority | null
      cancel?: boolean
      reason: string
    }
  | { type: 'availability'; id: string; status: 'Available' | 'Unavailable' }
  | { type: 'review'; id: string; action: 'delivered' | 'returned'; reason: string }
export type Action = Command | LiveCommand

export async function request(
  path: string,
  method = 'GET',
  data?: unknown,
  revision?: number,
  retried = false,
): Promise<any> {
  const auth = await token()
  const response = await fetch(base + path, {
    method,
    signal: AbortSignal.timeout(30000),
    cache: 'no-store',
    headers: {
      ...(auth ? { Authorization: 'Bearer ' + auth } : {}),
      ...(method === 'GET'
        ? {}
        : {
            'Content-Type': 'application/json',
            ...(revision != null ? { 'Idempotency-Key': crypto.randomUUID() } : {}),
            ...(!auth ? { 'X-Demo-Role': 'coordinator' } : {}),
            ...(revision != null ? { 'If-Match': String(revision) } : {}),
          }),
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  }).catch(() => {
    throw new Error('Could not reach FastAPI. Check the server and refresh before retrying.')
  })
  if (response.status === 401 && cloudSignIn) {
    if (!retried) {
      try {
        await token(true)
        return request(path, method, data, revision, true)
      } catch {
        /* Fall through to session expiration message. */
      }
    }
    clearSession()
    throw new Error('Session expired. Sign in again.')
  }
  if (!response.ok) {
    const result = await response.json().catch(() => ({}))
    throw new Error(
      (response.status === 409 ? 'Conflict · ' : '') +
        (result.error || 'Server error ' + response.status),
    )
  }
  return response.json()
}

export async function loadServer(): Promise<Snapshot> {
  const data = apiSchema.parse(await request('/state'))
  try {
    const stored = JSON.parse(localStorage.getItem(preferences) ?? 'null')
    const valid = settingsSchema.safeParse(stored)
    if (valid.success) data.settings = valid.data
  } catch {
    /* Browser preferences are optional. */
  }
  return data
}

export async function executeServer(command: Action, current: Snapshot) {
  const post = (path: string, data?: unknown) => request(path, 'POST', data, current.revision)
  const patch = (path: string, data: unknown) => request(path, 'PATCH', data, current.revision)
  switch (command.type) {
    case 'generate':
      return post('/allocations/generate', {
        categories: command.categories,
        weights: command.weights,
      })
    case 'confirm':
      return post('/allocations/' + command.id + '/confirm')
    case 'cancelPlan':
      return post('/allocations/' + command.id + '/cancel', { reason: command.reason })
    case 'adjust': {
      const { id, type, ...body } = command
      return post('/allocations/' + id + '/override', body)
    }
    case 'claim':
      return post('/deliveries/' + command.id + '/claim', { volunteerId: command.volunteerId })
    case 'cancel':
    case 'depart':
    case 'deliver': {
      const route = { cancel: 'cancel', depart: 'start', deliver: 'complete' }[command.type]
      const volunteerId = current.deliveries.find((d) => d.id === command.id)?.volunteerId
      return post('/deliveries/' + command.id + '/' + route, { volunteerId })
    }
    case 'review':
      return post('/deliveries/' + command.id + '/review', {
        action: command.action,
        reason: command.reason,
      })
    case 'availability':
      return patch('/volunteers/' + command.id, { status: command.status })
    case 'shelter':
    case 'inventory': {
      const { id, ...body } = command.data
      const path = command.type === 'shelter' ? '/shelters' : '/inventory'
      return id ? patch(path + '/' + id, body) : post(path, body)
    }
    case 'request':
      return post('/requests', { ...command.data, confirmed: true })
    case 'reset': {
      const result = await post('/demo/reset', { confirm: true })
      localStorage.removeItem(preferences)
      return result
    }
    case 'settings':
      localStorage.setItem(preferences, JSON.stringify(settingsSchema.parse(command.data)))
      return
    default:
      throw new Error('Action unavailable in connected mode.')
  }
}
export const hasServer = (s: State): s is Snapshot => 'revision' in s


export async function extractRequest(message: string, language: string) {
  const schema = z.object({
    source: z.enum(['mock', 'bedrock']),
    data: z.object({
      people: z.number().int().min(0).max(1000000),
      existing: z.number().int().min(0).max(1000000),
      urgency: z.enum(priorities),
      language: z.enum(['English', 'Hindi', 'Telugu']),
      items: z.array(z.object({
        category: z.enum(categories),
        quantity: z.number().int().min(1).max(1000000),
      })).min(1).max(6),
    }),
  })
  return schema.parse(
    await request('/requests/extract', 'POST', {
      message, language,
    })
  )
}
