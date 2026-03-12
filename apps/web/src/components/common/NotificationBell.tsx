import { useState, useEffect, useCallback, useRef } from 'react'
import { api } from '../../lib/api'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type NotificationType = 'TASK_OVERDUE' | 'TASK_ASSIGNED' | 'TASK_COMPLETED' | 'MENTION'

interface Notification {
  id:        string
  type:      NotificationType
  title:     string
  body:      string | null
  relatedId: string | null
  read:      boolean
  createdAt: string
}

const TYPE_ICON: Record<NotificationType, string> = {
  TASK_OVERDUE:   '⚠️',
  TASK_ASSIGNED:  '📋',
  TASK_COMPLETED: '✅',
  MENTION:        '💬',
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60_000)
  if (mins < 1)  return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24)  return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

const POLL_MS = 30_000

export function NotificationBell() {
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [unreadCount,   setUnreadCount]   = useState(0)
  const [open,          setOpen]          = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await api.get<{
        data: { notifications: Notification[]; unreadCount: number }
      }>('/notifications')
      setNotifications(res.data.data.notifications)
      setUnreadCount(res.data.data.unreadCount)
    } catch { /* ignore */ }
  }, [])

  // Initial fetch + polling
  useEffect(() => {
    void fetchNotifications()
    const timer = setInterval(() => { void fetchNotifications() }, POLL_MS)
    return () => clearInterval(timer)
  }, [fetchNotifications])

  // Close dropdown on outside click
  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    if (open) document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [open])

  async function handleMarkAllRead() {
    try {
      await api.patch('/notifications/read-all')
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
      setUnreadCount(0)
    } catch { /* ignore */ }
  }

  async function handleMarkRead(id: string) {
    try {
      await api.patch(`/notifications/${id}/read`)
      setNotifications((prev) =>
        prev.map((n) => n.id === id ? { ...n, read: true } : n),
      )
      setUnreadCount((c) => Math.max(0, c - 1))
    } catch { /* ignore */ }
  }

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Bell button */}
      <button
        onClick={() => setOpen((v) => !v)}
        className="relative p-1.5 rounded hover:bg-gray-800 transition-colors"
        title="Notifications"
      >
        <span className="text-base leading-none">🔔</span>
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-0.5 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {/* Dropdown */}
      {open && (
        <div className="absolute right-0 top-full mt-1 w-80 bg-white rounded-xl shadow-2xl border border-gray-100 z-50">
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
            <span className="text-sm font-semibold text-gray-900">Notifications</span>
            {unreadCount > 0 && (
              <button
                onClick={() => void handleMarkAllRead()}
                className="text-xs text-indigo-600 hover:text-indigo-800"
              >
                Mark all read
              </button>
            )}
          </div>

          {/* List */}
          <div className="max-h-80 overflow-y-auto">
            {notifications.length === 0 ? (
              <p className="px-4 py-6 text-xs text-gray-400 text-center">No notifications</p>
            ) : (
              notifications.slice(0, 10).map((n) => (
                <div
                  key={n.id}
                  onClick={() => { if (!n.read) void handleMarkRead(n.id) }}
                  className={[
                    'flex items-start gap-3 px-4 py-3 border-b border-gray-50 last:border-0 cursor-pointer hover:bg-gray-50 transition-colors',
                    !n.read ? 'bg-indigo-50/40' : '',
                  ].join(' ')}
                >
                  <span className="flex-shrink-0 mt-0.5 text-base">{TYPE_ICON[n.type]}</span>
                  <div className="flex-1 min-w-0">
                    <p className={['text-xs truncate', !n.read ? 'font-semibold text-gray-900' : 'text-gray-700'].join(' ')}>
                      {n.title}
                    </p>
                    {n.body && (
                      <p className="text-[11px] text-gray-500 truncate mt-0.5">{n.body}</p>
                    )}
                    <p className="text-[10px] text-gray-400 mt-0.5">{timeAgo(n.createdAt)}</p>
                  </div>
                  {!n.read && (
                    <span className="flex-shrink-0 mt-1.5 w-2 h-2 bg-indigo-500 rounded-full" />
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
