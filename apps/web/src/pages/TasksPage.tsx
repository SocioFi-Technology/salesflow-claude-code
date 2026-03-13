import { useState, useEffect, useCallback } from 'react'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { CreateTaskModal } from '../components/common/CreateTaskModal'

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
  creator:     { id: string; firstName: string; lastName: string } | null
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
// Date helpers
// ---------------------------------------------------------------------------

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

function isToday(iso: string) {
  const d = startOfDay(new Date(iso))
  const t = startOfDay(new Date())
  return d.getTime() === t.getTime()
}

function isFuture(iso: string) {
  return new Date(iso) > new Date()
}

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

// ---------------------------------------------------------------------------
// Group tasks
// ---------------------------------------------------------------------------

type Group = 'overdue' | 'today' | 'upcoming' | 'no-date' | 'done'

function groupTasks(tasks: Task[]): Record<Group, Task[]> {
  const result: Record<Group, Task[]> = { overdue: [], today: [], upcoming: [], 'no-date': [], done: [] }

  for (const t of tasks) {
    if (t.status === 'DONE' || t.status === 'CANCELLED') {
      result.done.push(t)
      continue
    }
    if (t.status === 'OVERDUE') {
      result.overdue.push(t)
      continue
    }
    if (!t.dueAt) {
      result['no-date'].push(t)
      continue
    }
    if (isToday(t.dueAt)) {
      result.today.push(t)
    } else if (isFuture(t.dueAt)) {
      result.upcoming.push(t)
    } else {
      result.overdue.push(t)
    }
  }

  return result
}

// ---------------------------------------------------------------------------
// TaskRow
// ---------------------------------------------------------------------------

interface TaskRowProps {
  task:       Task
  canAct:     boolean
  onComplete: (id: string) => void
  onDelete:   (id: string) => void
}

function TaskRow({ task, canAct, onComplete, onDelete }: TaskRowProps) {
  const isDone = task.status === 'DONE' || task.status === 'CANCELLED'

  return (
    <div className={['group flex items-center gap-3 px-4 py-3 border-b border-gray-50 last:border-0 hover:bg-gray-50/50 transition-colors', isDone ? 'opacity-50' : ''].join(' ')}>
      {/* Checkbox */}
      {canAct && !isDone ? (
        <button
          onClick={() => onComplete(task.id)}
          className="flex-shrink-0 w-4 h-4 rounded border border-gray-400 hover:border-indigo-500 hover:bg-indigo-50 transition-colors"
          title="Mark complete"
        />
      ) : (
        <span className={['flex-shrink-0 w-4 h-4 rounded border text-center text-[10px] leading-4', isDone ? 'bg-green-500 border-green-500 text-white' : 'border-gray-300'].join(' ')}>
          {isDone ? '✓' : ''}
        </span>
      )}

      {/* Title */}
      <p className={['flex-1 text-sm min-w-0 truncate', isDone ? 'line-through text-gray-400' : 'text-gray-800'].join(' ')}>
        {task.title}
      </p>

      {/* Meta */}
      <div className="flex items-center gap-2 flex-shrink-0">
        <span className={['px-2 py-0.5 rounded-full text-[10px] font-medium', PRIORITY_COLOR[task.priority]].join(' ')}>
          {task.priority}
        </span>
        <span className={['px-2 py-0.5 rounded-full text-[10px] font-medium', STATUS_COLOR[task.status]].join(' ')}>
          {task.status.replace('_', ' ')}
        </span>
        {task.dueAt && !isDone && (
          <span className={['text-xs', task.status === 'OVERDUE' ? 'text-red-600 font-medium' : 'text-gray-400'].join(' ')}>
            {fmtDue(task.dueAt)}
          </span>
        )}
        {task.assignee && (
          <span className="text-xs text-gray-400">
            {task.assignee.firstName} {task.assignee.lastName[0]}.
          </span>
        )}
        {task.relatedType && (
          <span className="text-[10px] text-gray-300 uppercase">{task.relatedType}</span>
        )}
      </div>

      {/* Delete */}
      {canAct && (
        <button
          onClick={() => onDelete(task.id)}
          className="opacity-0 group-hover:opacity-100 text-gray-300 hover:text-red-500 text-xs transition-opacity ml-1"
          title="Delete task"
        >
          ✕
        </button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// GroupSection
// ---------------------------------------------------------------------------

interface GroupSectionProps {
  label:      string
  tasks:      Task[]
  color:      string
  canAct:     (task: Task) => boolean
  onComplete: (id: string) => void
  onDelete:   (id: string) => void
  collapsed?: boolean
}

function GroupSection({ label, tasks, color, canAct, onComplete, onDelete, collapsed: initCollapsed = false }: GroupSectionProps) {
  const [collapsed, setCollapsed] = useState(initCollapsed)
  if (tasks.length === 0) return null
  return (
    <div className="mb-4">
      <button
        className="flex items-center gap-2 w-full text-left px-4 py-2 hover:bg-gray-50 rounded-lg"
        onClick={() => setCollapsed((v) => !v)}
      >
        <span className={['text-xs font-semibold uppercase tracking-wide', color].join(' ')}>{label}</span>
        <span className="text-xs text-gray-400 font-normal">({tasks.length})</span>
        <span className="ml-auto text-gray-400 text-xs">{collapsed ? '▶' : '▼'}</span>
      </button>
      {!collapsed && (
        <div className="bg-white rounded-lg border border-gray-100 overflow-hidden">
          {tasks.map((t) => (
            <TaskRow
              key={t.id}
              task={t}
              canAct={canAct(t)}
              onComplete={onComplete}
              onDelete={onDelete}
            />
          ))}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// TasksPage
// ---------------------------------------------------------------------------

type Tab = 'my' | 'team'

export default function TasksPage() {
  const { user } = useAuth()
  const [tab,        setTab]        = useState<Tab>('my')
  const [tasks,      setTasks]      = useState<Task[]>([])
  const [loading,    setLoading]    = useState(true)
  const [showCreate, setShowCreate] = useState(false)

  const isManagerOrAdmin = user?.role === 'ADMIN' || user?.role === 'MANAGER'

  const fetchTasks = useCallback(async () => {
    setLoading(true)
    try {
      const params: Record<string, string> = { limit: '200' }
      if (tab === 'my' && user?.id) params.assigneeId = user.id
      const res = await api.get<{ data: { tasks: Task[] } }>('/tasks', { params })
      setTasks(res.data.data.tasks)
    } catch { /* ignore */ } finally {
      setLoading(false)
    }
  }, [tab, user?.id])

  useEffect(() => { void fetchTasks() }, [fetchTasks])

  async function handleComplete(id: string) {
    await api.patch(`/tasks/${id}/complete`)
    void fetchTasks()
  }

  async function handleDelete(id: string) {
    await api.delete(`/tasks/${id}`)
    void fetchTasks()
  }

  function canAct(task: Task): boolean {
    if (isManagerOrAdmin) return true
    return task.creatorId === user?.id || task.assigneeId === user?.id
  }

  const groups = groupTasks(tasks)
  const activeCount = tasks.filter((t) => t.status !== 'DONE' && t.status !== 'CANCELLED').length

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-6 py-5 border-b border-gray-100 flex items-center justify-between flex-shrink-0">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">Tasks</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {loading ? '…' : `${activeCount} active task${activeCount !== 1 ? 's' : ''}`}
          </p>
        </div>
        <button
          onClick={() => setShowCreate(true)}
          className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 transition-colors"
        >
          + New Task
        </button>
      </div>

      {/* Tabs — only show Team tab for manager/admin */}
      {isManagerOrAdmin && (
        <div className="flex px-6 border-b border-gray-100 flex-shrink-0">
          {(['my', 'team'] as Tab[]).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={[
                'px-4 py-3 text-sm font-medium border-b-2 transition-colors -mb-px',
                tab === t
                  ? 'border-indigo-600 text-indigo-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700',
              ].join(' ')}
            >
              {t === 'my' ? 'My Tasks' : 'Team Tasks'}
            </button>
          ))}
        </div>
      )}

      {/* Task groups */}
      <div className="flex-1 overflow-y-auto px-6 py-4">
        {loading ? (
          <div className="flex items-center justify-center h-40">
            <p className="text-gray-400 text-sm">Loading tasks…</p>
          </div>
        ) : tasks.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-40 gap-2">
            <p className="text-gray-400 text-sm">No tasks yet.</p>
            <button
              onClick={() => setShowCreate(true)}
              className="text-indigo-600 text-sm hover:underline"
            >
              Create your first task
            </button>
          </div>
        ) : (
          <>
            <GroupSection
              label="Overdue"
              tasks={groups.overdue}
              color="text-red-600"
              canAct={canAct}
              onComplete={handleComplete}
              onDelete={handleDelete}
            />
            <GroupSection
              label="Due Today"
              tasks={groups.today}
              color="text-amber-600"
              canAct={canAct}
              onComplete={handleComplete}
              onDelete={handleDelete}
            />
            <GroupSection
              label="Upcoming"
              tasks={groups.upcoming}
              color="text-blue-600"
              canAct={canAct}
              onComplete={handleComplete}
              onDelete={handleDelete}
            />
            <GroupSection
              label="No Due Date"
              tasks={groups['no-date']}
              color="text-gray-500"
              canAct={canAct}
              onComplete={handleComplete}
              onDelete={handleDelete}
            />
            <GroupSection
              label="Completed"
              tasks={groups.done}
              color="text-green-600"
              canAct={canAct}
              onComplete={handleComplete}
              onDelete={handleDelete}
              collapsed
            />
          </>
        )}
      </div>

      {/* Create modal */}
      {showCreate && (
        <CreateTaskModal
          onClose={() => setShowCreate(false)}
          onCreated={() => { setShowCreate(false); void fetchTasks() }}
        />
      )}
    </div>
  )
}
