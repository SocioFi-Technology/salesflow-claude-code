import { useState, useEffect, useCallback } from 'react'
import { api } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import { CreateTaskModal } from './CreateTaskModal'
import type { RelatedType } from './ActivityTimeline'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type TaskPriority = 'HIGH' | 'MEDIUM' | 'LOW'
type TaskStatus   = 'PENDING' | 'IN_PROGRESS' | 'DONE' | 'CANCELLED' | 'OVERDUE'

interface Task {
  id:          string
  title:       string
  description: string | null
  priority:    TaskPriority
  status:      TaskStatus
  dueAt:       string | null
  completedAt: string | null
  relatedId:   string | null
  relatedType: string | null
  assigneeId:  string | null
  assignee:    { id: string; firstName: string; lastName: string } | null
  creatorId:   string | null
  createdAt:   string
}

const PRIORITY_COLOR: Record<TaskPriority, string> = {
  HIGH:   'text-red-600 bg-red-50',
  MEDIUM: 'text-amber-600 bg-amber-50',
  LOW:    'text-green-600 bg-green-50',
}

const STATUS_COLOR: Record<TaskStatus, string> = {
  PENDING:     'text-gray-600 bg-gray-100',
  IN_PROGRESS: 'text-blue-600 bg-blue-50',
  DONE:        'text-green-700 bg-green-50',
  CANCELLED:   'text-gray-400 bg-gray-50',
  OVERDUE:     'text-red-700 bg-red-50',
}

// ---------------------------------------------------------------------------
// TaskRow
// ---------------------------------------------------------------------------

interface TaskRowProps {
  task:         Task
  canAct:       boolean
  onComplete:   (id: string) => void
  onDelete:     (id: string) => void
}

function TaskRow({ task, canAct, onComplete, onDelete }: TaskRowProps) {
  const isDone = task.status === 'DONE' || task.status === 'CANCELLED'

  function fmtDue(iso: string): string {
    const d = new Date(iso)
    const now = new Date()
    const diffMs = d.getTime() - now.getTime()
    const diffDays = Math.ceil(diffMs / 86_400_000)
    if (diffDays < 0) return `${Math.abs(diffDays)}d overdue`
    if (diffDays === 0) return 'Due today'
    if (diffDays === 1) return 'Due tomorrow'
    return `Due ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
  }

  return (
    <div className={['group flex items-start gap-2 py-2', isDone ? 'opacity-50' : ''].join(' ')}>
      {/* Checkbox */}
      {canAct && !isDone ? (
        <button
          onClick={() => onComplete(task.id)}
          className="mt-0.5 flex-shrink-0 w-4 h-4 rounded border border-gray-400 hover:border-indigo-500 hover:bg-indigo-50 transition-colors"
          title="Mark complete"
        />
      ) : (
        <span className={['mt-0.5 flex-shrink-0 w-4 h-4 rounded text-center text-xs leading-4', isDone ? 'bg-green-500 text-white' : 'border border-gray-300'].join(' ')}>
          {isDone ? '✓' : ''}
        </span>
      )}

      {/* Content */}
      <div className="flex-1 min-w-0">
        <p className={['text-xs font-medium truncate', isDone ? 'line-through text-gray-400' : 'text-gray-800'].join(' ')}>
          {task.title}
        </p>
        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
          {/* Priority badge */}
          <span className={['px-1.5 py-0.5 rounded text-[10px] font-medium', PRIORITY_COLOR[task.priority]].join(' ')}>
            {task.priority}
          </span>
          {/* Status badge */}
          <span className={['px-1.5 py-0.5 rounded text-[10px] font-medium', STATUS_COLOR[task.status]].join(' ')}>
            {task.status.replace('_', ' ')}
          </span>
          {/* Due date */}
          {task.dueAt && !isDone && (
            <span className={['text-[10px]', task.status === 'OVERDUE' ? 'text-red-600 font-medium' : 'text-gray-400'].join(' ')}>
              {fmtDue(task.dueAt)}
            </span>
          )}
          {/* Assignee */}
          {task.assignee && (
            <span className="text-[10px] text-gray-400">
              → {task.assignee.firstName} {task.assignee.lastName}
            </span>
          )}
        </div>
      </div>

      {/* Delete */}
      {canAct && (
        <button
          onClick={() => onDelete(task.id)}
          className="opacity-0 group-hover:opacity-100 text-gray-300 hover:text-red-500 text-xs transition-opacity flex-shrink-0"
          title="Delete task"
        >
          ✕
        </button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// TaskPanel
// ---------------------------------------------------------------------------

interface Props {
  relatedId:   string
  relatedType: RelatedType
}

export function TaskPanel({ relatedId, relatedType }: Props) {
  const { user } = useAuth()
  const [tasks,       setTasks]       = useState<Task[]>([])
  const [loading,     setLoading]     = useState(true)
  const [showCreate,  setShowCreate]  = useState(false)

  const isManagerOrAdmin = user?.role === 'ADMIN' || user?.role === 'MANAGER'

  const fetchTasks = useCallback(async () => {
    try {
      const res = await api.get<{ data: { tasks: Task[] } }>('/tasks', {
        params: { relatedId, relatedType, limit: 100 },
      })
      setTasks(res.data.data.tasks)
    } catch {
      // ignore
    } finally {
      setLoading(false)
    }
  }, [relatedId, relatedType])

  useEffect(() => { void fetchTasks() }, [fetchTasks])

  async function handleComplete(id: string) {
    try {
      await api.patch(`/tasks/${id}/complete`)
      void fetchTasks()
    } catch { /* ignore */ }
  }

  async function handleDelete(id: string) {
    try {
      await api.delete(`/tasks/${id}`)
      void fetchTasks()
    } catch { /* ignore */ }
  }

  function canAct(task: Task): boolean {
    if (isManagerOrAdmin) return true
    return task.creatorId === user?.id || task.assigneeId === user?.id
  }

  const activeTasks    = tasks.filter((t) => t.status !== 'DONE' && t.status !== 'CANCELLED')
  const completedTasks = tasks.filter((t) => t.status === 'DONE' || t.status === 'CANCELLED')

  return (
    <div className="space-y-2">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
          Tasks {tasks.length > 0 && <span className="text-gray-400 font-normal">({tasks.length})</span>}
        </h4>
        <button
          onClick={() => setShowCreate(true)}
          className="text-xs text-indigo-600 hover:text-indigo-800 font-medium"
        >
          + Add task
        </button>
      </div>

      {/* Task list */}
      {loading ? (
        <p className="text-xs text-gray-400 py-2">Loading…</p>
      ) : tasks.length === 0 ? (
        <p className="text-xs text-gray-400 py-2">No tasks yet.</p>
      ) : (
        <div className="divide-y divide-gray-50">
          {activeTasks.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              canAct={canAct(task)}
              onComplete={handleComplete}
              onDelete={handleDelete}
            />
          ))}
          {completedTasks.length > 0 && activeTasks.length > 0 && (
            <div className="py-1">
              <p className="text-[10px] text-gray-400 font-medium uppercase tracking-wide">Completed</p>
            </div>
          )}
          {completedTasks.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              canAct={canAct(task)}
              onComplete={handleComplete}
              onDelete={handleDelete}
            />
          ))}
        </div>
      )}

      {/* Create task modal */}
      {showCreate && (
        <CreateTaskModal
          relatedId={relatedId}
          relatedType={relatedType}
          onClose={() => setShowCreate(false)}
          onCreated={() => { setShowCreate(false); void fetchTasks() }}
        />
      )}
    </div>
  )
}
