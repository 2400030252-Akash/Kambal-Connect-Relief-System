import { useEffect, useRef, useState } from 'react'
import { request } from '../services/api'

async function wave(blob: Blob) {
  if (!blob.size || blob.size > 10 * 1024 * 1024)
    throw new Error('Select a nonempty audio file under 10 MB.')
  const ctx = new AudioContext({ sampleRate: 16000 })
  try {
    const buffer = await ctx.decodeAudioData(await blob.arrayBuffer())
    if (buffer.duration > 60 || buffer.duration < 1)
      throw new Error('Choose a recording between 1 and 60 seconds.')
    const pcm = buffer.getChannelData(0)
    const bytes = new Uint8Array(44 + pcm.length * 2),
      view = new DataView(bytes.buffer)
    const chars = (i: number, s: string) => bytes.set(new TextEncoder().encode(s), i)
    const int = (i: number, n: number) => view.setUint32(i, n, true)
    chars(0, 'RIFF')
    int(4, bytes.length - 8)
    chars(8, 'WAVEfmt ')
    int(16, 16)
    int(20, 65537)
    int(24, 16000)
    int(28, 32000)
    int(32, 1048578)
    chars(36, 'data')
    int(40, pcm.length * 2)
    pcm.forEach((v, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true))
    let binary = ''
    for (let pos = 0; pos < bytes.length; pos += 8192)
      binary += String.fromCharCode(...bytes.subarray(pos, pos + 8192))
    return btoa(binary)
  } finally {
    await ctx.close()
  }
}
export function Voice({ onText }: { onText: (text: string) => void }) {
  const [clip, setClip] = useState<Blob>(),
    [language, setLanguage] = useState('en-IN'),
    [synthetic, consent] = useState(false)
  const [recording, setRecording] = useState(false),
    [status, report] = useState(''),
    [busy, setBusy] = useState(false)
  const recorder = useRef<MediaRecorder | null>(null),
    active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      recorder.current?.stream.getTracks().forEach((t) => t.stop())
    }
  }, [])
  async function record() {
    if (recording) {
      recorder.current?.stop()
      return
    }
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const r = new MediaRecorder(stream)
      recorder.current = r
      const pieces: Blob[] = []
      r.ondataavailable = (e) => pieces.push(e.data)
      const timer = setTimeout(() => {
        if (r.state === 'recording') r.stop()
      }, 59000)
      r.onstop = () => {
        clearTimeout(timer)
        r.stream.getTracks().forEach((t) => t.stop())
        setRecording(false)
        setClip(new Blob(pieces, { type: r.mimeType }))
        report('Recording ready for review.')
      }
      r.start()
      setRecording(true)
    } catch {
      stream?.getTracks().forEach((t) => t.stop())
      report('Microphone unavailable. Choose a file or use text.')
    }
  }
  async function transcribe() {
    if (!clip || !synthetic) return
    setBusy(true)
    report('Validating clip…')
    try {
      const job = await request('/voice', 'POST', { wav: await wave(clip), language, synthetic })
      for (let i = 0; i < 60 && active.current; i++) {
        await new Promise((resolve) => setTimeout(resolve, 3000))
        if (!active.current) return
        const result = await request('/voice/' + job.job)
        if (result.status === 'COMPLETED') {
          onText(result.text)
          report('Transcribed · edit the message before extracting.')
          return
        }
        if (result.status === 'FAILED') throw new Error('Transcription failed. Use text input.')
        report('Transcription · ' + result.status)
      }
      report('Polling ended. Check the job before retrying.')
    } catch (e) {
      report(e instanceof Error ? e.message : 'Transcription unavailable.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <fieldset className="space-y-3 min-w-0" disabled={busy}>
      <label>
        Voice language
        <select value={language} onChange={(e) => setLanguage(e.target.value)}>
          <option value="en-IN">English</option>
          <option value="hi-IN">Hindi</option>
          <option value="te-IN">Telugu</option>
        </select>
      </label>
      <input
        aria-label="Audio file"
        type="file"
        accept="audio/wav,audio/webm,audio/mpeg,audio/mp4"
        disabled={recording}
        onChange={(e) => setClip(e.target.files?.[0])}
      />
      <label className="check">
        <input type="checkbox" checked={synthetic} onChange={(e) => consent(e.target.checked)} />
        Synthetic audio only · send to private S3 and Transcribe
      </label>
      <div className="actions">
        <button type="button" className="btn" onClick={record}>
          {recording ? 'Stop recording' : 'Record'}
        </button>
        <button
          type="button"
          className="btn"
          disabled={!clip || recording || !synthetic}
          onClick={transcribe}
        >
          Transcribe
        </button>
      </div>
      <small role="status">{status}</small>
    </fieldset>
  )
}
