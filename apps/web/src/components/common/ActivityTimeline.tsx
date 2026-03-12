import { useEffect, useState } from 'react'
import { api } from '../../lib/api'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type RelatedType = 'LEAD' | 'DEAL' | 'CONTACT' | 'ACCOUNT'

interface ActivityUser {
  id: string
  firstName: string
  lastName: string
}

interface Activity {
  id: string
  type: 'NOTE' | 'CALL' | 'EMAIL' | 'MEETING' | 'STATUS_CHANGE' | 'SCORE_CHANGE' | 'AI_DRAFT'
  direction: 'INBOUND' | 'OUTBOUND' | null
  body: string | null
  metadata: unknown
  relatedId: string
  relatedType: RelatedType
  userId: string | null
  createdAt: string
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
  { icon: string; bg: string; label: string }
> = {
  NOTE:          { icon: '📝', bg: 'bg-gray-100',   label: 'Note'          },
  CALL:          { icon: '📞', bg: 'bg-blue-100',   label: 'Call'          },
  EMAIL:         { icon: '✉️',  bg: 'bg-indigo-100', label: 'Email'         },
  MEETING:       { icon: '🗓️',  bg: 'bg-green-100',  label: 'Meeting'       },
  STATUS_CHANGE: { icon: '🔄', bg: 'bg-yellow-100', label: 'Status change' },
  SCORE_CHANGE:  { icon: '📊', bg: 'bg-orange-100', label: 'Score change'  },
  AI_DRAFT:      { icon: '🤖', bg: 'bg-purple-100', label: 'AI draft'      },
}

function formatDate(iso: string) {
  const d = new Date(iso)
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

// Map relatedType → API path segment
const TYPE_PATH: Record<RelatedType, string> = {
  LEAD:    'leads',
  DEAL:    'deals',
  CONTACT: 'contacts',
  ACCOUNT: 'accounts',
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function ActivityTimeline({ relatedId, relatedType, className = '' }: Props) {
  const [activities, setActivities] = useState<Activity[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!relatedId) return
    setLoading(true)
    setError(null)

    const path = TYPE_PATH[relatedType]
    api
      .get<{ data: { activities: Activity[] } | Activity[]; error: string | null }>(
        `/${path}/${relatedId}`,
      )
      .then((res) => {
        // The detail endpoint returns activities inside the data object
        const payload = res.data.data
        const list: Activity[] = Array.isArray(payload)
          ? payload
          : (payload as { activities?: Activity[] })?.activities ?? []
        setActivities(list)
      })
      .catch((err) => {
        setError(err.response?.data?.error ?? 'Failed to load activities')
      })
      .finally(() => setLoading(false))
  }, [relatedId, relatedType])

  if (loading) {
    return (
      <div className={`space-y-3 ${className}`}>
        {[...Array(3)].map((_, i) => (
          <div key={i} className="animate-pulse flex gap-3">
            <div className="w-8 h-8 rounded-full bg-gray-200 flex-shrink-0" />
            <div className="flex-1 space-y-2 pt-1">
              <div className="h-3 bg-gray-200 rounded w-1/3" />
              <div className="h-3 bg-gray-200 rounded w-2/3" />
            </div>
          </div>
        ))}
      </div>
    )
  }

  if (error) {
    return <p className={`text-sm text-red-500 ${className}`}>{error}</p>
  }

  if (activities.length === 0) {
    return (
      <div className={`text-center py-12 ${className}`}>
        <p className="text-sm text-gray-400">No activity yet</p>
      </div>
    )
  }

  return (
    <ol className={`relative border-l border-gray-200 ml-3 space-y-6 ${className}`}>
      {activities.map((a) => {
        const meta = TYPE_META[a.type] ?? { icon: '•', bg: 'bg-gray-100', label: a.type }
        const userName = a.user
          ? `${a.user.firstName} ${a.user.lastName}`
          : 'System'

        return (
          <li key={a.id} className="ml-6">
            {/* Dot */}
            <span
              className={`absolute -left-3 flex items-center justify-center w-6 h-6 rounded-full ${meta.bg} ring-4 ring-white text-xs`}
            >
              {meta.icon}
            </span>

            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                {/* Header */}
                <p className="text-xs font-medium text-gray-700 flex items-center gap-1.5 flex-wrap">
                  <span>{meta.label}</span>
                  {a.direction && (
                    <span className="text-gray-400">
                      ({a.direction.toLowerCase()})
                    </span>
                  )}
                  <span className="text-gray-400">·</span>
                  <span className="text-gray-500">{userName}</span>
                </p>

                {/* Body */}
                {a.body && (
                  <p className="mt-0.5 text-sm text-gray-600 break-words whitespace-pre-wrap">
                    {a.body}
                  </p>
                )}
              </div>

              {/* Timestamp */}
              <time className="text-xs text-gray-400 whitespace-nowrap flex-shrink-0 mt-0.5">
                {formatDate(a.createdAt)}
              </time>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
