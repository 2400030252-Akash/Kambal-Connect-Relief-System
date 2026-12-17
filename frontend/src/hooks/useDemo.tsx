import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ZodError } from 'zod'
import { AlertCircle, CheckCircle2, X } from 'lucide-react'
import { localGateway as gateway, storageKey, type Command } from '../services/gateway'
import {
  executeServer,
  loadServer,
  offline,
  hasServer,
  type Action,
  type Snapshot,
} from '../services/api'
import { analytics, type Metrics } from '../services/analytics'
import type { State } from '../types/domain'

type Demo = {
  s: State
  m: Metrics
  send: (action: Action, message: string) => Promise<boolean>
  live?: Snapshot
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
const queryKey = ['demo']
export function DemoProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const {
    data: s,
    isPending,
    isError,
    refetch,
  } = useQuery<State>({
    queryKey,
    queryFn: offline ? gateway.load : loadServer,
    retry: false,
    staleTime: offline ? Infinity : 4000,
    refetchInterval: offline ? false : 12000,
  })
  const live = s && hasServer(s) ? s : undefined
  const m = useMemo(() => s && { ...analytics(s), ...live?.metrics }, [s, live])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const clear = () => {
    setNotice('')
    setError('')
  }
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(clear, 3500)
      return () => clearTimeout(timer)
    }
  }, [notice])
  useEffect(() => {
    if (!offline) return
    function sync(e: StorageEvent) {
      if (e.key === storageKey) void refetch()
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [refetch])
  async function send(action: Action, message: string) {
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
            : 'Could not load the SQLite operations data. Check the FastAPI server and retry.'}
        </p>
        <button className="btn" onClick={() => void refetch()}>
          Try again
        </button>{' '}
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
        {error && <p role="alert">{error}</p>}
      </main>
    )
  return (
    <Context.Provider value={{ s, m, live, busy, send, error, clear: () => setError('') }}>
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
