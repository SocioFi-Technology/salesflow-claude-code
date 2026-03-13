import { useState, useEffect } from 'react'
import { api } from '../../lib/api'
import type { RelatedType } from './ActivityTimeline'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export const LOG_TYPES = ['NOTE', 'CALL', 'EMAIL', 'MEETING'] as const
export type LogType = typeof LOG_TYPES[number]

export const LOG_META: Record<LogType, { icon: string; label: string }> = {
  NOTE:    { icon: '📝', label: 'Note'    },
  CALL:    { icon: '📞', label: 'Call'    },
  EMAIL:   { icon: '✉️',  label: 'Email'   },
  MEETING: { icon: '🗓️',  label: 'Meeting' },
}

interface Props {
  type:        LogType
  relatedId:   string
  relatedType: RelatedType
  onClose:     () => void
  onLogged:    () => void
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function LogActivityModal({ type, relatedId, relatedType, onClose, onLogged }: Props) {
  const meta = LOG_META[type]

  // Common fields
  const [body,      setBody]      = useState('')
  const [direction, setDirection] = useState<'OUTBOUND' | 'INBOUND'>('OUTBOUND')

  // CALL-specific
  const [duration,    setDuration]    = useState('')
  const [callOutcome, setCallOutcome] = useState('')

  // EMAIL / MEETING
  const [subject, setSubject] = useState('')

  // MEETING-specific
  const [location,  setLocation]  = useState('')
  const [attendees, setAttendees] = useState('')
  const [outcome,   setOutcome]   = useState('')

  const [saving, setSaving] = useState(false)
  const [error,  setError]  = useState<string | null>(null)

  // Escape to close
  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  async function handleSubmit() {
    if (type === 'NOTE' && !body.trim()) return
    setSaving(true)
    setError(null)
    try {
      const payload: Record<string, unknown> = {
        type,
        relatedId,
        relatedType,
        body: body.trim() || null,
      }

      if (type === 'CALL' || type === 'EMAIL') {
        payload.direction = direction
      }

      if (type === 'EMAIL' || type === 'MEETING') {
        payload.subject = subject.trim() || null
      }

      if (type === 'CALL') {
        payload.duration    = duration !== '' ? parseInt(duration, 10) : null
        payload.callOutcome = callOutcome || null
      }

      if (type === 'MEETING') {
        payload.location  = location.trim() || null
        payload.outcome   = outcome.trim() || null
        payload.attendees = attendees
          ? attendees.split(',').map((s) => s.trim()).filter(Boolean)
          : null
      }

      await api.post('/activities', payload)
      onLogged()
    } catch (e: unknown) {
      const err = e as { response?: { data?: { error?: string } } }
      setError(err.response?.data?.error ?? 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 z-50 bg-black/30" onClick={onClose} />

      {/* Modal */}
      <div className="fixed z-50 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-white rounded-xl shadow-2xl w-full max-w-md">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h3 className="text-sm font-semibold text-gray-900">
            {meta.icon} Log {meta.label}
          </h3>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-xl leading-none"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-3 max-h-[70vh] overflow-y-auto">
          {error && (
            <p className="text-xs text-red-600 bg-red-50 px-3 py-2 rounded">{error}</p>
          )}

          {/* Direction toggle — CALL / EMAIL */}
          {(type === 'CALL' || type === 'EMAIL') && (
            <div className="flex gap-2">
              {(['OUTBOUND', 'INBOUND'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDirection(d)}
                  className={[
                    'px-3 py-1 text-xs rounded-full font-medium transition-colors',
                    direction === d
                      ? 'bg-indigo-600 text-white'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200',
                  ].join(' ')}
                >
                  {d === 'OUTBOUND' ? '↗ Outbound' : '↙ Inbound'}
                </button>
              ))}
            </div>
          )}

          {/* Subject — EMAIL / MEETING */}
          {(type === 'EMAIL' || type === 'MEETING') && (
            <input
              type="text"
              placeholder="Subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="block w-full rounded border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          )}

          {/* CALL: duration + outcome */}
          {type === 'CALL' && (
            <div className="flex gap-2">
              <input
                type="number"
                min={0}
                placeholder="Duration (min)"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                className="w-32 rounded border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
              <select
                value={callOutcome}
                onChange={(e) => setCallOutcome(e.target.value)}
                className="flex-1 rounded border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
              >
                <option value="">Outcome…</option>
                <option value="CONNECTED">Connected</option>
                <option value="NO_ANSWER">No answer</option>
                <option value="VOICEMAIL">Voicemail</option>
              </select>
            </div>
          )}

          {/* MEETING: location + attendees */}
          {type === 'MEETING' && (
            <>
              <input
                type="text"
                placeholder="Location"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="block w-full rounded border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
              <input
                type="text"
                placeholder="Attendees (comma-separated)"
                value={attendees}
                onChange={(e) => setAttendees(e.target.value)}
                className="block w-full rounded border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </>
          )}

          {/* Notes / body */}
          <textarea
            autoFocus={type === 'NOTE'}
            rows={4}
            placeholder={
              type === 'NOTE'    ? 'Add a note…'          :
              type === 'CALL'    ? 'Call notes…'           :
              type === 'EMAIL'   ? 'Email summary…'        :
                                   'Meeting notes…'
            }
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && e.metaKey) handleSubmit() }}
            className="block w-full rounded border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500 resize-none"
          />

          {/* MEETING: outcome */}
          {type === 'MEETING' && (
            <textarea
              rows={2}
              placeholder="Meeting outcome"
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
              className="block w-full rounded border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500 resize-none"
            />
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-2 px-5 py-3 border-t border-gray-100">
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-100 rounded"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={saving || (type === 'NOTE' && !body.trim())}
            className="px-4 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded hover:bg-indigo-700 disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </>
  )
}
