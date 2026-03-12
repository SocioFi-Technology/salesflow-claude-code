import { useEffect, useState, useCallback, memo } from 'react'
import { api } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type RelatedType = 'LEAD' | 'DEAL' | 'CONTACT' | 'ACCOUNT'

interface ActivityUser {
  id: string
  firstName: string
  lastName: string
}

interface ActivityMetadata {
  subject?: string | null
  duration?: number | null       // minutes (CALL)
  callOutcome?: string | null    // CALL
  attendees?: string[] | null    // MEETING
  location?: string | null       // MEETING
  outcome?: string | null        // MEETING
  fromStage?: string | null      // STATUS_CHANGE
  toStage?: string | null        // STATUS_CHANGE
  fromScore?: number | null      // SCORE_CHANGE
  toScore?: number | null        // SCORE_CHANGE
}

interface Activity {
  id: string
  type: 'NOTE' | 'CALL' | 'EMAIL' | 'MEETING' | 'STATUS_CHANGE' | 'SCORE_CHANGE' | 'AI_DRAFT'
  direction: 'INBOUND' | 'OUTBOUND' | null
  body: string | null
  metadata: ActivityMetadata | null
  relatedId: string
  relatedType: RelatedType
  userId: string | null
  createdAt: string
  updatedAt: string
  user: ActivityUser | null
}

interface Props {
  relatedId: string
  relatedType: RelatedType
  /** Extra CSS classes for the container */
  className?: string
}

// ---------------------------------------------------------------------------
// Icon + colour per activity type
// ---------------------------------------------------------------------------

const TYPE_META: Record<
  Activity['type'],
  { icon: string; bg: string; label: string; editable: boolean }
> = {
  NOTE:          { icon: '📝', bg: 'bg-gray-100',   label: 'Note',          editable: true  },
  CALL:          { icon: '📞', bg: 'bg-blue-100',   label: 'Call',          editable: true  },
  EMAIL:         { icon: '✉️',  bg: 'bg-indigo-100', label: 'Email',         editable: true  },
  MEETING:       { icon: '🗓️',  bg: 'bg-green-100',  label: 'Meeting',       editable: true  },
  STATUS_CHANGE: { icon: '🔄', bg: 'bg-yellow-100', label: 'Status change', editable: false },
  SCORE_CHANGE:  { icon: '📊', bg: 'bg-orange-100', label: 'Score change',  editable: false },
  AI_DRAFT:      { icon: '🤖', bg: 'bg-purple-100', label: 'AI draft',      editable: false },
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function hashColor(str: string): string {
  const COLORS = [
    'bg-red-400', 'bg-orange-400', 'bg-amber-400', 'bg-yellow-400',
    'bg-lime-400', 'bg-green-400', 'bg-teal-400', 'bg-cyan-400',
    'bg-blue-400', 'bg-indigo-400', 'bg-violet-400', 'bg-pink-400',
  ]
  let h = 0
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0
  return COLORS[h % COLORS.length]
}

type DateGroup = 'Today' | 'Yesterday' | 'This week' | 'This month' | 'Earlier'
const GROUP_ORDER: DateGroup[] = ['Today', 'Yesterday', 'This week', 'This month', 'Earlier']

function getDateGroup(iso: string): DateGroup {
  const now = new Date()
  const date = new Date(iso)
  const diffMs = now.getTime() - date.getTime()
  const diffDays = Math.floor(diffMs / 86_400_000)

  if (diffDays < 1) return 'Today'
  if (diffDays < 2) return 'Yesterday'
  if (diffDays < 7) return 'This week'
  if (diffDays < 31) return 'This month'
  return 'Earlier'
}

function groupActivities(list: Activity[]): Array<{ group: DateGroup; items: Activity[] }> {
  const map = new Map<DateGroup, Activity[]>()
  for (const a of list) {
    const g = getDateGroup(a.createdAt)
    if (!map.has(g)) map.set(g, [])
    map.get(g)!.push(a)
  }
  return GROUP_ORDER.filter((g) => map.has(g)).map((g) => ({ group: g, items: map.get(g)! }))
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso)
  const group = getDateGroup(iso)
  if (group === 'Today') {
    return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  }
  return d.toLocaleString(undefined, {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

function buildSummary(a: Activity): string {
  const m = a.metadata ?? {}
  switch (a.type) {
    case 'CALL': {
      const dir = a.direction ? a.direction.toLowerCase() : null
      const dur = m.duration != null ? `${m.duration}m` : null
      const out = m.callOutcome ?? null
      return [dir && `${dir} call`, out, dur].filter(Boolean).join(' · ')
    }
    case 'EMAIL': {
      const dir = a.direction ? a.direction.toLowerCase() : null
      const subj = m.subject ?? null
      return [dir && `${dir} email`, subj].filter(Boolean).join(' · ')
    }
    case 'MEETING': {
      const subj = m.subject ?? null
      const loc = m.location ?? null
      const att = m.attendees?.length ? `${m.attendees.length} attendee${m.attendees.length > 1 ? 's' : ''}` : null
      return [subj ?? 'Meeting', loc, att].filter(Boolean).join(' · ')
    }
    case 'NOTE':
      return a.body ? a.body.slice(0, 100) + (a.body.length > 100 ? '…' : '') : 'Note'
    case 'STATUS_CHANGE':
      return m.fromStage && m.toStage
        ? `${m.fromStage} → ${m.toStage}`
        : 'Status updated'
    case 'SCORE_CHANGE':
      return m.fromScore != null && m.toScore != null
        ? `Score: ${m.fromScore} → ${m.toScore}`
        : 'Score updated'
    case 'AI_DRAFT':
      return m.subject ? `Draft: ${m.subject}` : 'AI draft generated'
    default:
      return a.body?.slice(0, 100) ?? ''
  }
}

// ---------------------------------------------------------------------------
// EditActivityModal
// ---------------------------------------------------------------------------

interface EditActivityModalProps {
  activity: Activity
  onClose: () => void
  onSaved: (updated: Activity) => void
}

function EditActivityModal({ activity, onClose, onSaved }: EditActivityModalProps) {
  const m = activity.metadata ?? {}
  const [direction, setDirection] = useState(activity.direction ?? '')
  const [body, setBody] = useState(activity.body ?? '')
  const [subject, setSubject] = useState(m.subject ?? '')
  const [duration, setDuration] = useState(m.duration != null ? String(m.duration) : '')
  const [callOutcome, setCallOutcome] = useState(m.callOutcome ?? '')
  const [location, setLocation] = useState(m.location ?? '')
  const [outcome, setOutcome] = useState(m.outcome ?? '')
  const [attendees, setAttendees] = useState(m.attendees?.join(', ') ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const type = activity.type

  async function handleSave() {
    setSaving(true)
    setError(null)
    try {
      const payload: Record<string, unknown> = {}
      if (direction) payload.direction = direction || null
      payload.body = body || null
      if (['EMAIL', 'MEETING'].includes(type)) payload.subject = subject || null
      if (type === 'CALL') {
        payload.duration = duration !== '' ? parseInt(duration, 10) : null
        payload.callOutcome = callOutcome || null
      }
      if (type === 'MEETING') {
        payload.location = location || null
        payload.outcome = outcome || null
        payload.attendees = attendees
          ? attendees.split(',').map((s) => s.trim()).filter(Boolean)
          : null
      }

      const res = await api.put<{ data: Activity; error: string | null }>(
        `/activities/${activity.id}`,
        payload,
      )
      onSaved(res.data.data)
    } catch (e: unknown) {
      const err = e as { response?: { data?: { error?: string } } }
      setError(err.response?.data?.error ?? 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-lg">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b">
          <h2 className="text-base font-semibold text-gray-900">
            Edit {TYPE_META[type]?.label ?? type}
          </h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-xl leading-none"
          >
            ×
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-4 space-y-4 max-h-[65vh] overflow-y-auto">
          {error && (
            <p className="text-sm text-red-600 bg-red-50 px-3 py-2 rounded-lg">{error}</p>
          )}

          {/* Direction — CALL / EMAIL */}
          {['CALL', 'EMAIL'].includes(type) && (
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Direction</label>
              <select
                value={direction}
                onChange={(e) => setDirection(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="">— none —</option>
                <option value="INBOUND">Inbound</option>
                <option value="OUTBOUND">Outbound</option>
              </select>
            </div>
          )}

          {/* Subject — EMAIL / MEETING */}
          {['EMAIL', 'MEETING'].includes(type) && (
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Subject</label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          )}

          {/* Duration + Call outcome — CALL */}
          {type === 'CALL' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Duration (min)
                </label>
                <input
                  type="number"
                  min={0}
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Outcome</label>
                <select
                  value={callOutcome}
                  onChange={(e) => setCallOutcome(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">— none —</option>
                  <option value="CONNECTED">Connected</option>
                  <option value="NO_ANSWER">No answer</option>
                  <option value="VOICEMAIL">Voicemail</option>
                </select>
              </div>
            </div>
          )}

          {/* Location + Attendees + Outcome — MEETING */}
          {type === 'MEETING' && (
            <>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Location</label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Attendees (comma-separated)
                </label>
                <input
                  type="text"
                  value={attendees}
                  onChange={(e) => setAttendees(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Meeting outcome
                </label>
                <textarea
                  rows={2}
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                />
              </div>
            </>
          )}

          {/* Body / notes */}
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Notes</label>
            <textarea
              rows={4}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm rounded-lg border border-gray-300 hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="px-4 py-2 text-sm rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// ActivityRow
// ---------------------------------------------------------------------------

interface ActivityRowProps {
  activity: Activity
  currentUserId: string | null
  currentUserRole: string | null
  onEdit: (a: Activity) => void
  onDelete: (id: string) => void
}

function ActivityRow({ activity: a, currentUserId, currentUserRole, onEdit, onDelete }: ActivityRowProps) {
  const [expanded, setExpanded] = useState(false)
  const meta = TYPE_META[a.type] ?? { icon: '•', bg: 'bg-gray-100', label: a.type, editable: false }
  const userName = a.user ? `${a.user.firstName} ${a.user.lastName}` : 'System'
  const initials = a.user
    ? `${a.user.firstName[0] ?? ''}${a.user.lastName[0] ?? ''}`.toUpperCase()
    : '?'
  const avatarBg = a.user ? hashColor(a.user.id) : 'bg-gray-400'

  const isOwner = currentUserId != null && a.userId === currentUserId
  const isManagerOrAdmin = currentUserRole === 'MANAGER' || currentUserRole === 'ADMIN'
  const canModify = meta.editable && (isOwner || isManagerOrAdmin)

  const summary = buildSummary(a)
  const hasExpanded = !!a.body && a.type !== 'NOTE'

  return (
    <li className="group ml-6">
      {/* Timeline dot */}
      <span
        className={`absolute -left-3 flex items-center justify-center w-6 h-6 rounded-full ${meta.bg} ring-4 ring-white text-xs select-none`}
      >
        {meta.icon}
      </span>

      <div className="flex items-start gap-2">
        {/* Avatar */}
        <div
          className={`flex-shrink-0 w-7 h-7 rounded-full ${avatarBg} flex items-center justify-center text-[10px] font-bold text-white mt-0.5`}
          title={userName}
        >
          {initials}
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-gray-800 leading-snug truncate">
                {summary || meta.label}
              </p>
              <p className="text-xs text-gray-400">{userName}</p>
            </div>

            {/* Right side: timestamp + actions */}
            <div className="flex items-center gap-1 flex-shrink-0">
              <time className="text-xs text-gray-400 whitespace-nowrap">
                {formatTimestamp(a.createdAt)}
              </time>

              {/* Hover-reveal action buttons */}
              {canModify && (
                <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button
                    onClick={() => onEdit(a)}
                    title="Edit"
                    className="p-1 rounded hover:bg-gray-100 text-gray-400 hover:text-gray-700"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536M9 13l6.586-6.586a2 2 0 112.828 2.828L11.828 15.828A2 2 0 019 15.828V13z" />
                    </svg>
                  </button>
                  <button
                    onClick={() => onDelete(a.id)}
                    title="Delete"
                    className="p-1 rounded hover:bg-red-50 text-gray-400 hover:text-red-500"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6M9 7h6m2 0H7m4-3h2a1 1 0 011 1v1H8V5a1 1 0 011-1h2z" />
                    </svg>
                  </button>
                </div>
              )}

              {/* Expand toggle */}
              {hasExpanded && (
                <button
                  onClick={() => setExpanded((v) => !v)}
                  className="p-1 rounded hover:bg-gray-100 text-gray-400"
                  title={expanded ? 'Collapse' : 'Expand'}
                >
                  <svg
                    className={`w-3 h-3 transition-transform ${expanded ? 'rotate-180' : ''}`}
                    fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                  </svg>
                </button>
              )}
            </div>
          </div>

          {/* Expanded body */}
          {expanded && a.body && (
            <div className="mt-1.5 text-sm text-gray-600 whitespace-pre-wrap break-words bg-gray-50 rounded-lg px-3 py-2">
              {a.body}
            </div>
          )}

          {/* NOTE body always visible */}
          {a.type === 'NOTE' && a.body && (
            <div className="mt-1 text-sm text-gray-600 whitespace-pre-wrap break-words">
              {a.body}
            </div>
          )}

          {/* MEETING metadata detail */}
          {a.type === 'MEETING' && a.metadata && (
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
              {a.metadata.location && (
                <span className="text-xs text-gray-500">📍 {a.metadata.location}</span>
              )}
              {a.metadata.attendees && a.metadata.attendees.length > 0 && (
                <span className="text-xs text-gray-500">
                  👥 {a.metadata.attendees.join(', ')}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </li>
  )
}

// ---------------------------------------------------------------------------
// ActivityTimeline
// ---------------------------------------------------------------------------

export const ActivityTimeline = memo(function ActivityTimeline({ relatedId, relatedType, className = '' }: Props) {
  const { user } = useAuth()
  const [activities, setActivities] = useState<Activity[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [editTarget, setEditTarget] = useState<Activity | null>(null)

  const fetchActivities = useCallback(() => {
    if (!relatedId) return
    setLoading(true)
    setError(null)
    api
      .get<{ data: { activities: Activity[]; total: number }; error: string | null }>(
        `/activities?relatedId=${encodeURIComponent(relatedId)}&relatedType=${relatedType}&limit=100`,
      )
      .then((res) => {
        setActivities(res.data.data?.activities ?? [])
      })
      .catch((e: unknown) => {
        const err = e as { response?: { data?: { error?: string } } }
        setError(err.response?.data?.error ?? 'Failed to load activities')
      })
      .finally(() => setLoading(false))
  }, [relatedId, relatedType])

  useEffect(() => {
    fetchActivities()
  }, [fetchActivities])

  async function handleDelete(id: string) {
    if (!window.confirm('Delete this activity? This cannot be undone.')) return
    try {
      await api.delete(`/activities/${id}`)
      setActivities((prev) => prev.filter((a) => a.id !== id))
    } catch (e: unknown) {
      const err = e as { response?: { data?: { error?: string } } }
      alert(err.response?.data?.error ?? 'Failed to delete activity')
    }
  }

  function handleSaved(updated: Activity) {
    setActivities((prev) => prev.map((a) => (a.id === updated.id ? updated : a)))
    setEditTarget(null)
  }

  // ── Loading skeleton ──────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className={`space-y-4 ${className}`}>
        {[...Array(4)].map((_, i) => (
          <div key={i} className="animate-pulse flex gap-3">
            <div className="w-7 h-7 rounded-full bg-gray-200 flex-shrink-0" />
            <div className="flex-1 space-y-1.5 pt-1">
              <div className="h-3 bg-gray-200 rounded w-1/3" />
              <div className="h-3 bg-gray-200 rounded w-2/3" />
            </div>
          </div>
        ))}
      </div>
    )
  }

  // ── Error ─────────────────────────────────────────────────────────────────
  if (error) {
    return <p className={`text-sm text-red-500 ${className}`}>{error}</p>
  }

  // ── Empty ─────────────────────────────────────────────────────────────────
  if (activities.length === 0) {
    return (
      <div className={`text-center py-12 ${className}`}>
        <p className="text-2xl mb-2">💬</p>
        <p className="text-sm text-gray-400">No activity yet</p>
      </div>
    )
  }

  const groups = groupActivities(activities)

  return (
    <>
      <div className={`space-y-6 ${className}`}>
        {groups.map(({ group, items }) => (
          <div key={group}>
            {/* Date group header */}
            <div className="flex items-center gap-2 mb-3">
              <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                {group}
              </span>
              <div className="flex-1 h-px bg-gray-200" />
            </div>

            {/* Timeline list */}
            <ol className="relative border-l border-gray-200 ml-3 space-y-5">
              {items.map((a) => (
                <ActivityRow
                  key={a.id}
                  activity={a}
                  currentUserId={user?.id ?? null}
                  currentUserRole={user?.role ?? null}
                  onEdit={setEditTarget}
                  onDelete={handleDelete}
                />
              ))}
            </ol>
          </div>
        ))}
      </div>

      {/* Edit modal */}
      {editTarget && (
        <EditActivityModal
          activity={editTarget}
          onClose={() => setEditTarget(null)}
          onSaved={handleSaved}
        />
      )}
    </>
  )
})
