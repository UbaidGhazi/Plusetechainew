import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, useToast } from '../../components/ui/index.js'
import { Card, QueryState } from '../app/parts.jsx'
import { errorMessage, fieldErrorsOf } from '../app/errors.js'
import { api } from '../../lib/apiClient.js'
import { cx } from '../../lib/cx.js'

// The receptionist's voice (docs/leads-revenue-agents-plan.md, part 5): one voice for every call,
// or the ticked voices taking turns call by call. Each voice has a sample to hear first.

function SampleButton({ voice, name, playing, onPlay }) {
  return (
    <button
      type="button"
      onClick={() => onPlay(voice)}
      aria-label={`${playing ? 'Stop' : 'Play'} a sample of ${name}`}
      className="a-colors inline-flex min-h-8 items-center gap-1 rounded-pill border border-line-2 px-2.5 text-xs font-medium text-blue-ink hover:bg-blue-tint focus-visible:outline-2 focus-visible:outline-blue"
    >
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5">
        {playing ? <path d="M5 4h2v8H5zM9 4h2v8H9z" fill="currentColor" /> : <path d="M5 3.5v9l7-4.5z" fill="currentColor" />}
      </svg>
      {playing ? 'Stop' : 'Sample'}
    </button>
  )
}

function Form({ settings }) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [mode, setMode] = useState(settings.mode)
  const [voice, setVoice] = useState(settings.voice)
  const [rotation, setRotation] = useState(settings.rotation.length ? settings.rotation : settings.choices.map((c) => c.key))
  const [errors, setErrors] = useState({})
  const [playing, setPlaying] = useState(null)
  const audio = useRef(null)

  useEffect(() => () => audio.current?.pause(), [])

  function play(key) {
    audio.current?.pause()
    if (playing === key) return setPlaying(null)
    const a = new Audio(`/api/admin/voice/samples/${key}`)
    audio.current = a
    a.onended = () => setPlaying(null)
    a.onerror = () => {
      setPlaying(null)
      toast({ title: 'The sample did not load', description: 'Check that the voice agent is on, then try again.', variant: 'error' })
    }
    setPlaying(key)
    a.play().catch(() => setPlaying(null))
  }

  const save = useMutation({
    mutationFn: () => api('/admin/voice/settings', { method: 'PUT', body: { mode, voice, rotation: mode === 'turns' ? rotation : [] } }),
    onSuccess: (saved) => {
      setErrors({})
      queryClient.setQueryData(['admin', 'voice', 'settings'], (old) => ({ ...old, ...saved }))
      toast({ title: saved.mode === 'turns' ? 'Voices now take turns' : 'Voice saved', description: 'New calls use it; calls in progress keep their voice.', variant: 'success' })
    },
    onError: (err) => {
      setErrors(fieldErrorsOf(err))
      toast({ title: 'Voice not saved', description: errorMessage(err, 'Try again.'), variant: 'error' })
    },
  })

  const toggle = (key) => setRotation((r) => (r.includes(key) ? r.filter((k) => k !== key) : [...r, key]))

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate()
      }}
      className="space-y-4"
    >
      <fieldset>
        <legend className="text-sm font-medium text-text">How calls pick a voice</legend>
        <div className="mt-2 flex flex-wrap gap-4 text-sm">
          {[
            ['one', 'One voice for every call'],
            ['turns', 'Voices take turns, call by call'],
          ].map(([k, label]) => (
            <label key={k} className="inline-flex min-h-9 items-center gap-2">
              <input type="radio" name="voice-mode" value={k} checked={mode === k} onChange={() => setMode(k)} className="size-4 accent-blue" />
              {label}
            </label>
          ))}
        </div>
        {errors.mode && <p className="mt-1 text-sm text-danger">{errors.mode}</p>}
      </fieldset>

      <fieldset>
        <legend className="text-sm font-medium text-text">{mode === 'one' ? 'Voice' : 'Voices in the rotation, in this order'}</legend>
        <ul className="mt-2 grid gap-2 sm:grid-cols-2">
          {settings.choices.map((c) => {
            const selected = mode === 'one' ? voice === c.key : rotation.includes(c.key)
            return (
              <li key={c.key} className={cx('flex items-center justify-between gap-3 rounded-control border p-3', selected ? 'border-blue bg-blue-tint/50' : 'border-line-2')}>
                <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2">
                  {mode === 'one' ? (
                    <input type="radio" name="voice" value={c.key} checked={voice === c.key} onChange={() => setVoice(c.key)} className="mt-0.5 size-4 accent-blue" />
                  ) : (
                    <input type="checkbox" checked={rotation.includes(c.key)} onChange={() => toggle(c.key)} className="mt-0.5 size-4 accent-blue" />
                  )}
                  <span>
                    <span className="block text-sm font-medium text-text">{c.name}</span>
                    <span className="block text-xs text-text-2">{c.description}</span>
                  </span>
                </label>
                <SampleButton voice={c.key} name={c.name} playing={playing === c.key} onPlay={play} />
              </li>
            )
          })}
        </ul>
        {(errors.voice || errors.rotation) && <p className="mt-1 text-sm text-danger">{errors.voice ?? errors.rotation}</p>}
        {mode === 'turns' && (
          <p className="mt-2 text-xs text-text-2">Useful to compare voices: the calls list shows which voice each call used. For everyday use, one voice keeps the brand consistent.</p>
        )}
      </fieldset>

      <Button type="submit" disabled={save.isPending}>
        {save.isPending ? 'Saving…' : 'Save voice'}
      </Button>
    </form>
  )
}

export function VoiceSettings() {
  const settings = useQuery({ queryKey: ['admin', 'voice', 'settings'], queryFn: () => api('/admin/voice/settings') })
  return (
    <Card title="Voice">
      <QueryState query={settings} label="the voice setting">
        {(s) => <Form settings={s} />}
      </QueryState>
    </Card>
  )
}
