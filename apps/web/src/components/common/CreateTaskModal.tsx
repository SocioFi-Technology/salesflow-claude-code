import { useState, useEffect } from 'react'
import { api } from '../../lib/api'
import type { RelatedType } from './ActivityTimeline'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type TaskPriority = 'HIGH' | 'MEDIUM' | 'LOW'

const PRIORITY_META: Record<TaskPriority, { label: string; color: string }> = {
  HIGH:   { label: 'High',   color: 'text-red-600 bg-red-50'     },
  MEDIUM: { label: 'Medium', color: 'text-amber-600 bg-amber-50' },
  LOW:    { label: 'Low',    color: 'text-green-600 bg-green-50' },
}

interface Props {
  relatedId?:   string
  relatedType?: RelatedType
  onClose:      () => void
  onCreated:    () => void
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function CreateTaskModal({ relatedId, relatedType, onClose, onCreated }: Props) {
  const [title,       setTitle]       = useState('')
  const [description, setDescription] = useState('')
  const [priority,    setPriority]    = useState<TaskPriority>('MEDIUM')
  const [dueAt,       setDueAt]       = useState('')
  const [saving,      setSaving]      = useState(false)
  const [error,       setError]       = useState<string | null>(null)

  // Escape to close
  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  async function handleSubmit() {
    if (!title.trim()) return
    setSaving(true)
    setError(null)
    try {
      await api.post('/tasks', {
        title:       title.trim(),
        description: description.trim() || null,
        priority,
        dueAt:       dueAt ? new Date(dueAt).toISOString() : null,
        relatedId:   relatedId   ?? null,
        relatedType: relatedType ?? null,
      })
      onCreated()
    } catch (e: unknown) {
      const err = e as { response?: { data?: { error?: string } } }
      setError(err.response?.data?.error ?? 'Failed to create task')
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
          <h3 className="text-sm font-semibold text-gray-900">✅ New Task</h3>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-xl leading-none"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-3">
          {error && (
            <p className="text-xs text-red-600 bg-red-50 px-3 py-2 rounded">{error}</p>
          )}

          {/* Title */}
          <input
            autoFocus
            type="text"
            placeholder="Task title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && e.metaKey) void handleSubmit() }}
            className="block w-full rounded border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />

          {/* Description */}
          <textarea
            rows={3}
            placeholder="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="block w-full rounded border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500 resize-none"
          />

          {/* Priority + Due date row */}
          <div className="flex gap-2">
            {/* Priority */}
            <div className="flex gap-1">
              {(Object.keys(PRIORITY_META) as TaskPriority[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPriority(p)}
                  className={[
                    'px-2.5 py-1 text-xs rounded-full font-medium transition-colors',
                    priority === p
                      ? PRIORITY_META[p].color + ' ring-1 ring-current'
                      : 'bg-gray-100 text-gray-500 hover:bg-gray-200',
                  ].join(' ')}
                >
                  {PRIORITY_META[p].label}
                </button>
              ))}
            </div>

            {/* Due date */}
            <input
              type="datetime-local"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
              className="flex-1 rounded border border-gray-300 px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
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
            onClick={() => void handleSubmit()}
            disabled={saving || !title.trim()}
            className="px-4 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded hover:bg-indigo-700 disabled:opacity-50"
          >
            {saving ? 'Creating…' : 'Create task'}
          </button>
        </div>
      </div>
    </>
  )
}
