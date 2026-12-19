import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ZodError } from 'zod'
import { AlertCircle, CheckCircle2, X } from 'lucide-react'
import { freshState, localGateway as gateway, storageKey, type Command } from '../services/gateway'
import {
  executeServer,
  loadServer,
  offline,
  hasServer,
  type Action,
  type Snapshot,
} from '../services/api'
import {
  clearSession,
  cloudSignIn,
  enterGuest as markGuest,
  exitGuest as unmarkGuest,
  hasCallback,
  hasSession,
  isGuest,
  startLogin,
} from '../services/auth'
import { analytics, type Metrics } from '../services/analytics'
import type { State } from '../types/domain'
import Landing from '../pages/Landing'

type Demo = {
  s: State
  m: Metrics
  send: (action: Action, message: string) => Promise<boolean>
  live?: Snapshot
  guest: boolean
  exitGuest: () => void
  login: (nextPath?: string) => void
  busy: boolean
  error: string
  clear: () => void
}
const Context = createContext<Demo | null>(null)
export function useDemo() {
  const value = useContext(Context)
  if (!value) throw new Error('Missing data provider')
  return value
}

export function DemoProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const [guest, setGuest] = useState<boolean>(() => isGuest())
  const [authNotice, setAuthNotice] = useState('')
  const showLanding = cloudSignIn && !guest && !hasSession() && !hasCallback()
  const queryKey = useMemo(() => ['demo', guest ? 'guest' : offline ? 'offline' : 'live'], [guest])

  const {
    data: s,
    isPending,
    isError,
    error: queryError,
    refetch,
  } = useQuery<State>({
    queryKey,
    enabled: !showLanding,
    queryFn: guest ? async () => freshState() : offline ? gateway.load : loadServer,
    retry: false,
    staleTime: offline || guest ? Infinity : 4000,
    refetchInterval:
      offline || guest
        ? false
        : (q) =>
            q.state.data && hasServer(q.state.data) && q.state.data.pending.length
              ? 1500
              : import.meta.env.VITE_CLIENT_ID
                ? 60000
                : 12000,
  })
  const live = !guest && s && hasServer(s) ? s : undefined
  const m = useMemo(() => s && { ...analytics(s), ...live?.metrics }, [s, live])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const clear = () => {
    setNotice('')
    setError('')
  }

  const explore = () => {
    setAuthNotice('')
    markGuest()
    setGuest(true)
  }
  const leaveGuest = () => {
    unmarkGuest()
    setGuest(false)
    client.removeQueries({ queryKey: ['demo', 'guest'] })
  }
  const login = (nextPath?: string) => {
    setAuthNotice('')
    void startLogin(nextPath)
  }

  useEffect(() => {
    if (notice) {
      const timer = setTimeout(clear, 3500)
      return () => clearTimeout(timer)
    }
  }, [notice])

  useEffect(() => {
    if (!offline || guest) return
    function sync(e: StorageEvent) {
      if (e.key === storageKey) void refetch()
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [refetch, guest])

  // If a stored cloud session was revoked/expired, return cleanly to the landing page.
  useEffect(() => {
    if (
      cloudSignIn &&
      !guest &&
      isError &&
      queryError instanceof Error &&
      /Session expired|Sign in required|Sign-in cancelled|Sign-in expired|Sign-in failed/.test(
        queryError.message,
      )
    ) {
      clearSession()
      setAuthNotice(queryError.message)
    }
  }, [guest, isError, queryError])

  async function send(action: Action, message: string) {
    if (guest) {
      setError('Guest preview is read-only. Sign in as a coordinator to save changes.')
      return false
    }
    if (busy) return false
    setBusy(true)
    clear()
    try {
      if (live) {
        const result = await executeServer(action, live)
        await client.invalidateQueries({ queryKey })
        setNotice(result?.result || message)
      } else if (offline) {
        client.setQueryData(queryKey, await gateway.execute(action as Command))
        setNotice(message)
      } else throw new Error('No server connection.')
      return true
    } catch (e) {
      if (live) void client.invalidateQueries({ queryKey })
      setError(
        e instanceof ZodError
          ? e.issues[0].message
          : e instanceof Error
            ? e.message
            : 'Could not save changes.',
      )
      return false
    } finally {
      setBusy(false)
    }
  }

  if (showLanding) {
    return <Landing onExplore={explore} onLogin={() => login()} notice={authNotice} />
  }
  if (isPending)
    return (
      <p role="status" className="p-10">
        Loading relief records…
      </p>
    )
  if (isError || !s || !m)
    return (
      <main className="mx-auto max-w-lg p-8 space-y-4">
        <h1>{offline ? 'Couldn’t load demo data' : 'Operations unavailable'}</h1>
        <p>
          {offline
            ? 'Check browser storage or reset invalid local records. Resetting removes your local changes.'
            : 'Could not load operations. Check API availability and coordinator sign-in, then retry.'}
        </p>
        <div className="actions">
          <button className="btn" onClick={() => void refetch()}>
            Try again
          </button>
          {cloudSignIn && (
            <button className="btn primary" onClick={explore}>
              Explore Demo
            </button>
          )}
          {offline && (
            <button
              className="btn primary"
              onClick={() => {
                if (confirm('Replace all local data with the initial scenario?'))
                  void send({ type: 'reset' }, 'Demo restored.')
              }}
            >
              Reset demo
            </button>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
      </main>
    )
  return (
    <Context.Provider
      value={{ s, m, live, guest, exitGuest: leaveGuest, login, busy, send, error, clear: () => setError('') }}
    >
      {children}
      {(notice || error) && (
        <div role={error ? 'alert' : 'status'} className={'toast ' + (error ? 'failure' : '')}>
          {error ? <AlertCircle size={19} /> : <CheckCircle2 size={19} />}
          {error || notice}
          <button aria-label="Dismiss" onClick={clear}>
            <X size={16} />
          </button>
        </div>
      )}
    </Context.Provider>
  )
}
