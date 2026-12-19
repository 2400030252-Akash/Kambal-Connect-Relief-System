// Cognito OAuth 2.0 Authorization Code + PKCE (S256) with persistent session & refresh renewal.
const domain = import.meta.env.VITE_AUTH_DOMAIN as string | undefined
const clientId = import.meta.env.VITE_CLIENT_ID as string | undefined
const redirect = location.origin + '/'
export const cloudSignIn = Boolean(domain && clientId)

const pkceKey = 'kambal.pkce'
const nextKey = 'kambal.next'
const sessionKey = 'kambal.session'
const guestKey = 'kambal.guest'

type StoredSession = { access: string; expires: number; refresh?: string }

const safePath = (p: string | null) =>
  p && p.startsWith('/') && !p.startsWith('//') && !p.includes('\\') ? p : '/'

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)))

function readSession(): StoredSession | null {
  try {
    const raw = JSON.parse(localStorage.getItem(sessionKey) ?? 'null')
    if (raw && typeof raw.access === 'string' && typeof raw.expires === 'number') {
      return raw as StoredSession
    }
  } catch {
    /* Ignore malformed storage. */
  }
  return null
}

function saveSession(next: StoredSession) {
  try {
    localStorage.setItem(sessionKey, JSON.stringify(next))
  } catch {
    /* Storage quota or private-mode restriction; falls back to memory. */
  }
}

let memorySession: StoredSession | null = null
const currentSession = () => memorySession ?? readSession()

export function clearSession() {
  memorySession = null
  try {
    localStorage.removeItem(sessionKey)
  } catch {
    /* Ignore storage errors. */
  }
}

export function isGuest() {
  try {
    return cloudSignIn && sessionStorage.getItem(guestKey) === '1'
  } catch {
    return false
  }
}

export function enterGuest() {
  try {
    sessionStorage.setItem(guestKey, '1')
  } catch {
    /* Ignore storage errors. */
  }
}

export function exitGuest() {
  try {
    sessionStorage.removeItem(guestKey)
  } catch {
    /* Ignore storage errors. */
  }
}

export function hasCallback() {
  if (!cloudSignIn) return false
  const q = new URLSearchParams(location.search)
  return q.has('code') || q.has('error')
}

export function hasSession() {
  if (!cloudSignIn) return false
  const s = currentSession()
  if (!s) return false
  return s.expires > Date.now() + 30_000 || Boolean(s.refresh)
}

export async function startLogin(nextPath?: string): Promise<void> {
  if (!cloudSignIn) throw new Error('Cloud sign-in is not configured.')
  exitGuest()
  const state = random()
  const verifier = random()
  const challenge = base64url(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
  )
  const target = safePath(nextPath ?? location.pathname + location.search + location.hash)
  sessionStorage.setItem(pkceKey, JSON.stringify({ state, verifier }))
  sessionStorage.setItem(nextKey, target)
  const query = new URLSearchParams({
    client_id: clientId!,
    response_type: 'code',
    scope: 'openid',
    redirect_uri: redirect,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  })
  location.replace(domain + '/oauth2/authorize?' + query)
}

async function exchange(body: Record<string, string>, fallbackRefresh?: string) {
  const response = await fetch(domain + '/oauth2/token', {
    method: 'POST',
    body: new URLSearchParams(body),
  })
  if (!response.ok) return null
  const result = await response.json()
  if (!result.access_token || typeof result.expires_in !== 'number') return null
  const stored: StoredSession = {
    access: result.access_token,
    expires: Date.now() + 1000 * result.expires_in,
    refresh: result.refresh_token || fallbackRefresh,
  }
  memorySession = stored
  saveSession(stored)
  return stored.access
}

async function authorize(forceRefresh = false): Promise<string> {
  if (!cloudSignIn) return ''
  const query = new URLSearchParams(location.search)
  if (query.has('code') || query.has('error')) {
    const pkce = JSON.parse(sessionStorage.getItem(pkceKey) ?? 'null')
    const next = safePath(sessionStorage.getItem(nextKey))
    sessionStorage.removeItem(pkceKey)
    sessionStorage.removeItem(nextKey)
    history.replaceState(null, '', next)
    if (next !== '/') window.dispatchEvent(new PopStateEvent('popstate'))
    if (query.has('error')) throw new Error('Sign-in cancelled. Try again.')
    if (!pkce || pkce.state !== query.get('state')) {
      throw new Error('Sign-in expired. Please retry.')
    }
    exitGuest()
    const fresh = await exchange({
      client_id: clientId!,
      code: query.get('code')!,
      grant_type: 'authorization_code',
      code_verifier: pkce.verifier,
      redirect_uri: redirect,
    })
    if (!fresh) throw new Error('Sign-in failed. Try again.')
    return fresh
  }
  const existing = currentSession()
  if (!forceRefresh && existing && existing.expires > Date.now() + 60_000) {
    return existing.access
  }
  if (existing?.refresh) {
    const renewed = await exchange(
      {
        client_id: clientId!,
        grant_type: 'refresh_token',
        refresh_token: existing.refresh,
      },
      existing.refresh,
    )
    if (renewed) return renewed
    clearSession()
  }
  if (existing && existing.expires <= Date.now() + 30_000) {
    clearSession()
  }
  throw new Error('Sign in required.')
}

let inflight: Promise<string> | undefined
export function token(forceRefresh = false) {
  if (!inflight) {
    inflight = authorize(forceRefresh).finally(() => {
      inflight = undefined
    })
  }
  return inflight
}

export async function signOut() {
  const existing = currentSession()
  clearSession()
  exitGuest()
  sessionStorage.removeItem(pkceKey)
  sessionStorage.removeItem(nextKey)
  if (cloudSignIn && existing?.refresh) {
    try {
      await fetch(domain + '/oauth2/revoke', {
        method: 'POST',
        body: new URLSearchParams({ token: existing.refresh, client_id: clientId! }),
      })
    } catch {
      /* Proceed to hosted logout even if revocation request fails offline. */
    }
  }
  if (cloudSignIn) {
    location.replace(
      domain + '/logout?' + new URLSearchParams({ client_id: clientId!, logout_uri: redirect }),
    )
  }
}
