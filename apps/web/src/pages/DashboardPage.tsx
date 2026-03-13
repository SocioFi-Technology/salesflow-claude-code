import { useState, useEffect, useCallback } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartTooltip,
  Legend, ResponsiveContainer, Cell,
} from 'recharts'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { DraftFollowupModal } from '../components/common/DraftFollowupModal'

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

type DashboardRange = 'thisWeek' | 'thisMonth' | 'last30' | 'thisQuarter'

interface DashboardSummary {
  kpis: {
    newLeadsCount:    number
    dealsClosedCount: number
    revenueMTD:       number
    winRate:          number
  }
  pipelineFunnel: Array<{
    stageId:    string
    stageName:  string
    dealCount:  number
    totalValue: number
    color:      string | null
  }>
  activityFeed: Array<{
    id:          string
    type:        string
    userId:      string | null
    userName:    string | null
    subject:     string | null
    relatedName: string | null
    createdAt:   string
  }>
  hotLeads: Array<{
    id:           string
    name:         string
    company:      string | null
    score:        number
    assignedTo:   string | null
    lastActivity: string | null
  }>
  myTasksToday: Array<{
    id:          string
    title:       string
    priority:    string
    relatedType: string | null
    relatedName: string | null
    dueDate:     string | null
  }>
  repLeaderboard: Array<{
    userId:           string
    name:             string
    activitiesCount:  number
    dealsClosedCount: number
    valueWon:         number
  }>
  stalledDeals: Array<{
    id:               string
    name:             string
    ownerName:        string | null
    stageName:        string | null
    lastActivityDays: number
  }>
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

function fmtCurrency(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000)     return `$${(n / 1_000).toFixed(1)}k`
  return `$${n.toLocaleString()}`
}

function fmtPct(n: number): string {
  return `${Math.round(n * 100)}%`
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60_000)
  if (mins <  1)  return 'just now'
  if (mins < 60)  return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs  < 24)  return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  if (days <  7)  return `${days}d ago`
  return new Date(iso).toLocaleDateString()
}

function dayLabel(iso: string): string {
  const d      = new Date(iso)
  const today  = new Date(); today.setHours(0, 0, 0, 0)
  const yest   = new Date(today); yest.setDate(yest.getDate() - 1)
  const base   = new Date(d); base.setHours(0, 0, 0, 0)
  if (base.getTime() === today.getTime()) return 'Today'
  if (base.getTime() === yest.getTime())  return 'Yesterday'
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function scoreClass(score: number): string {
  if (score >= 75) return 'bg-red-100   text-red-700'
  if (score >= 50) return 'bg-amber-100 text-amber-700'
  return 'bg-blue-100 text-blue-700'
}

const ACTIVITY_ICON: Record<string, string> = {
  NOTE:           '📝',
  CALL:           '📞',
  EMAIL:          '✉️',
  MEETING:        '📅',
  STATUS_CHANGE:  '🔄',
  SCORE_CHANGE:   '⭐',
  AI_DRAFT:       '🤖',
  TASK_COMPLETED: '✅',
}

const ACTIVITY_LABEL: Record<string, string> = {
  NOTE:           'added a note',
  CALL:           'logged a call',
  EMAIL:          'sent an email',
  MEETING:        'held a meeting',
  STATUS_CHANGE:  'changed stage',
  SCORE_CHANGE:   'updated score',
  AI_DRAFT:       'created AI draft',
  TASK_COMPLETED: 'completed a task',
}

const PRIORITY_DOT: Record<string, string> = {
  HIGH:   'bg-red-500',
  MEDIUM: 'bg-amber-400',
  LOW:    'bg-green-500',
}

const RANGE_LABELS: Record<DashboardRange, string> = {
  thisWeek:    'This Week',
  thisMonth:   'This Month',
  last30:      'Last 30 Days',
  thisQuarter: 'This Quarter',
}

const REFRESH_MS = 5 * 60 * 1000

// ─────────────────────────────────────────────────────────────────────────────
// Skeleton + WidgetCard
// ─────────────────────────────────────────────────────────────────────────────

function Skeleton({ className }: { className?: string }) {
  return <div className={`animate-pulse rounded bg-gray-200 ${className ?? ''}`} />
}

function WidgetCard({
  title,
  action,
  children,
  className = '',
}: {
  title:      string
  action?:    React.ReactNode
  children:   React.ReactNode
  className?: string
}) {
  return (
    <div className={`flex flex-col rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden ${className}`}>
      <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100">
        <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
        {action}
      </div>
      <div className="flex-1 px-5 py-4">{children}</div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Range Picker
// ─────────────────────────────────────────────────────────────────────────────

function RangePicker({
  value,
  onChange,
}: {
  value:    DashboardRange
  onChange: (r: DashboardRange) => void
}) {
  const ranges: DashboardRange[] = ['thisWeek', 'thisMonth', 'last30', 'thisQuarter']
  return (
    <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 gap-0.5">
      {ranges.map((r) => (
        <button
          key={r}
          onClick={() => onChange(r)}
          className={[
            'px-3 py-1.5 rounded-md text-xs font-medium transition-colors',
            value === r
              ? 'bg-white text-indigo-700 shadow-sm border border-gray-200'
              : 'text-gray-500 hover:text-gray-700',
          ].join(' ')}
        >
          {RANGE_LABELS[r]}
        </button>
      ))}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// KPI Row
// ─────────────────────────────────────────────────────────────────────────────

function KpiCard({
  label,
  value,
  icon,
  color,
  loading,
}: {
  label:   string
  value:   string
  icon:    string
  color:   string
  loading: boolean
}) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white shadow-sm p-5 flex items-start gap-4">
      <div className={`flex-shrink-0 w-10 h-10 rounded-lg ${color} flex items-center justify-center text-xl`}>
        {icon}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs text-gray-500 font-medium">{label}</p>
        {loading
          ? <Skeleton className="mt-1.5 h-7 w-24" />
          : <p className="mt-0.5 text-2xl font-bold text-gray-900 tracking-tight">{value}</p>
        }
      </div>
    </div>
  )
}

function KpiRow({ kpis, loading }: { kpis: DashboardSummary['kpis'] | null; loading: boolean }) {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      <KpiCard label="New Leads"    value={String(kpis?.newLeadsCount ?? 0)}   icon="🎯" color="bg-indigo-50" loading={loading} />
      <KpiCard label="Deals Closed" value={String(kpis?.dealsClosedCount ?? 0)} icon="🏆" color="bg-emerald-50" loading={loading} />
      <KpiCard label="Revenue MTD"  value={fmtCurrency(kpis?.revenueMTD ?? 0)}  icon="💰" color="bg-yellow-50" loading={loading} />
      <KpiCard label="Win Rate"     value={fmtPct(kpis?.winRate ?? 0)}           icon="📈" color="bg-rose-50"   loading={loading} />
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Pipeline Funnel
// ─────────────────────────────────────────────────────────────────────────────

function PipelineFunnelWidget({
  funnel,
  loading,
}: {
  funnel:  DashboardSummary['pipelineFunnel']
  loading: boolean
}) {
  if (loading) {
    return (
      <WidgetCard title="Pipeline Funnel">
        <Skeleton className="h-52 w-full" />
      </WidgetCard>
    )
  }

  if (funnel.length === 0) {
    return (
      <WidgetCard title="Pipeline Funnel">
        <div className="flex h-40 items-center justify-center text-sm text-gray-400">
          No active deals in the pipeline
        </div>
      </WidgetCard>
    )
  }

  const chartData = funnel.map((s) => ({
    name:       s.stageName.length > 14 ? `${s.stageName.slice(0, 13)}…` : s.stageName,
    fullName:   s.stageName,
    dealCount:  s.dealCount,
    totalValue: s.totalValue,
    color:      s.color ?? '#6366f1',
  }))

  return (
    <WidgetCard title="Pipeline Funnel">
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={chartData} barGap={3} barCategoryGap="32%">
          <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" vertical={false} />
          <XAxis
            dataKey="name"
            tick={{ fontSize: 11, fill: '#6b7280' }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            yAxisId="left"
            orientation="left"
            allowDecimals={false}
            tick={{ fontSize: 11, fill: '#6b7280' }}
            axisLine={false}
            tickLine={false}
            width={28}
          />
          <YAxis
            yAxisId="right"
            orientation="right"
            tickFormatter={(v: number) =>
              v >= 1_000_000 ? `$${(v / 1_000_000).toFixed(0)}M`
              : v >= 1_000   ? `$${(v / 1_000).toFixed(0)}k`
              : `$${v}`
            }
            tick={{ fontSize: 11, fill: '#6b7280' }}
            axisLine={false}
            tickLine={false}
            width={44}
          />
          <RechartTooltip
            contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #e5e7eb' }}
            formatter={(value: number, name: string) =>
              name === 'Deals'
                ? [value, 'Deals']
                : [`$${Number(value).toLocaleString()}`, 'Value']
            }
            labelFormatter={(_label: string, payload: Array<{ payload: { fullName: string } }>) =>
              payload?.[0]?.payload?.fullName ?? _label
            }
          />
          <Legend iconType="circle" iconSize={7} wrapperStyle={{ fontSize: 11, paddingTop: 4 }} />
          <Bar
            yAxisId="left"
            dataKey="dealCount"
            name="Deals"
            maxBarSize={26}
            radius={[3, 3, 0, 0]}
          >
            {chartData.map((entry, i) => (
              <Cell key={i} fill={entry.color} />
            ))}
          </Bar>
          <Bar
            yAxisId="right"
            dataKey="totalValue"
            name="Value"
            fill="#10b981"
            fillOpacity={0.75}
            maxBarSize={26}
            radius={[3, 3, 0, 0]}
          />
        </BarChart>
      </ResponsiveContainer>
    </WidgetCard>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Hot Leads
// ─────────────────────────────────────────────────────────────────────────────

function HotLeadsWidget({
  leads,
  loading,
}: {
  leads:   DashboardSummary['hotLeads']
  loading: boolean
}) {
  const [draftLeadId, setDraftLeadId] = useState<string | null>(null)

  return (
    <>
      <WidgetCard title="🔥 Hot Leads">
        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="h-7 w-10 rounded-full" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton className="h-3 w-32" />
                  <Skeleton className="h-3 w-20" />
                </div>
                <Skeleton className="h-6 w-16 rounded" />
              </div>
            ))}
          </div>
        ) : leads.length === 0 ? (
          <div className="flex h-32 items-center justify-center text-sm text-gray-400">
            No leads to display
          </div>
        ) : (
          <div className="space-y-2">
            {leads.map((lead) => (
              <div key={lead.id} className="flex items-center gap-3 py-1">
                <span className={`flex-shrink-0 min-w-[36px] px-1.5 py-0.5 rounded-full text-xs font-bold text-center tabular-nums ${scoreClass(lead.score)}`}>
                  {lead.score}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{lead.name}</p>
                  <p className="text-xs text-gray-400 truncate">
                    {lead.company ?? 'No company'}
                    {lead.lastActivity && <> · {timeAgo(lead.lastActivity)}</>}
                  </p>
                </div>
                <button
                  onClick={() => setDraftLeadId(lead.id)}
                  className="flex-shrink-0 px-2.5 py-1 rounded-md text-xs font-medium bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 transition-colors"
                >
                  Draft ✦
                </button>
              </div>
            ))}
          </div>
        )}
      </WidgetCard>

      {draftLeadId && (
        <DraftFollowupModal
          relatedId={draftLeadId}
          relatedType="LEAD"
          onClose={() => setDraftLeadId(null)}
        />
      )}
    </>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Activity Feed
// ─────────────────────────────────────────────────────────────────────────────

function ActivityFeedWidget({
  activities,
  loading,
}: {
  activities: DashboardSummary['activityFeed']
  loading:    boolean
}) {
  // Group by day
  const groups = new Map<string, typeof activities>()
  for (const a of activities) {
    const label = dayLabel(a.createdAt)
    const arr   = groups.get(label) ?? []
    arr.push(a)
    groups.set(label, arr)
  }

  return (
    <WidgetCard title="Activity Feed">
      <div className="max-h-72 overflow-y-auto -mx-5 px-5 space-y-4">
        {loading ? (
          Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex items-start gap-2.5">
              <Skeleton className="h-5 w-5 rounded-full flex-shrink-0 mt-0.5" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-3 w-48" />
                <Skeleton className="h-3 w-28" />
              </div>
            </div>
          ))
        ) : activities.length === 0 ? (
          <div className="flex h-32 items-center justify-center text-sm text-gray-400">
            No recent activity
          </div>
        ) : (
          Array.from(groups.entries()).map(([label, items]) => (
            <div key={label}>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                {label}
              </p>
              <div className="space-y-2.5">
                {items.map((a) => (
                  <div key={a.id} className="flex items-start gap-2.5">
                    <span className="flex-shrink-0 mt-0.5 text-sm leading-none">
                      {ACTIVITY_ICON[a.type] ?? '•'}
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-gray-800 leading-snug">
                        <span className="font-medium">{a.userName ?? 'Someone'}</span>
                        {' '}{ACTIVITY_LABEL[a.type] ?? a.type.toLowerCase()}
                        {a.relatedName && (
                          <> on <span className="font-medium">{a.relatedName}</span></>
                        )}
                      </p>
                      {a.subject && (
                        <p className="mt-0.5 text-[11px] text-gray-500 truncate">{a.subject}</p>
                      )}
                      <p className="mt-0.5 text-[10px] text-gray-400">{timeAgo(a.createdAt)}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </WidgetCard>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// My Tasks Today
// ─────────────────────────────────────────────────────────────────────────────

function MyTasksWidget({
  tasks,
  loading,
}: {
  tasks:   DashboardSummary['myTasksToday']
  loading: boolean
}) {
  const [completing, setCompleting] = useState(new Set<string>())
  const [done,       setDone]       = useState(new Set<string>())

  async function handleComplete(id: string) {
    setCompleting((p) => new Set(p).add(id))
    try {
      await api.patch(`/tasks/${id}/complete`)
      setDone((p) => new Set(p).add(id))
    } catch {
      // silently ignore
    } finally {
      setCompleting((p) => { const n = new Set(p); n.delete(id); return n })
    }
  }

  const visible = tasks.filter((t) => !done.has(t.id))

  return (
    <WidgetCard title="My Tasks Today">
      <div className="max-h-72 overflow-y-auto -mx-5 px-5 space-y-0.5">
        {loading ? (
          Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 py-2">
              <Skeleton className="h-4 w-4 rounded flex-shrink-0" />
              <Skeleton className="h-3 flex-1 max-w-[180px]" />
              <Skeleton className="h-2 w-2 rounded-full" />
            </div>
          ))
        ) : visible.length === 0 ? (
          <div className="flex h-32 items-center justify-center flex-col gap-2">
            <span className="text-2xl">✅</span>
            <p className="text-sm text-gray-400">All caught up for today!</p>
          </div>
        ) : (
          visible.map((task) => (
            <div
              key={task.id}
              className="flex items-start gap-2.5 py-1.5 rounded-lg -mx-2 px-2 hover:bg-gray-50 group"
            >
              <button
                onClick={() => void handleComplete(task.id)}
                disabled={completing.has(task.id)}
                className="flex-shrink-0 mt-0.5 w-4 h-4 rounded border-2 border-gray-300 hover:border-indigo-500 transition-colors flex items-center justify-center disabled:opacity-60"
                aria-label="Complete task"
              >
                {completing.has(task.id) && (
                  <span className="block w-2 h-2 rounded-full bg-indigo-400 animate-pulse" />
                )}
              </button>
              <div className="flex-1 min-w-0">
                <p className="text-sm text-gray-800 leading-snug">{task.title}</p>
                {task.relatedName && (
                  <p className="text-[11px] text-gray-400 truncate">
                    {task.relatedType} · {task.relatedName}
                  </p>
                )}
              </div>
              <span
                className={`flex-shrink-0 mt-1.5 w-2 h-2 rounded-full ${PRIORITY_DOT[task.priority] ?? 'bg-gray-300'}`}
                title={`${task.priority} priority`}
              />
            </div>
          ))
        )}
      </div>
    </WidgetCard>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Rep Leaderboard  (manager only)
// ─────────────────────────────────────────────────────────────────────────────

const MEDAL = ['🥇', '🥈', '🥉']

function RepLeaderboardWidget({
  leaderboard,
  loading,
}: {
  leaderboard: DashboardSummary['repLeaderboard']
  loading:     boolean
}) {
  return (
    <WidgetCard title="Rep Leaderboard">
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="h-5 w-5 rounded" />
              <Skeleton className="h-3 flex-1 max-w-[120px]" />
              <Skeleton className="h-3 w-10" />
              <Skeleton className="h-3 w-10" />
              <Skeleton className="h-3 w-16" />
            </div>
          ))}
        </div>
      ) : leaderboard.length === 0 ? (
        <div className="flex h-32 items-center justify-center text-sm text-gray-400">
          No rep data for this period
        </div>
      ) : (
        <div className="space-y-0.5">
          <div className="flex text-[11px] font-medium text-gray-400 pb-1.5 border-b border-gray-100">
            <span className="w-7 mr-1" />
            <span className="flex-1">Rep</span>
            <span className="w-14 text-right">Acts.</span>
            <span className="w-14 text-right">Closed</span>
            <span className="w-20 text-right">Revenue</span>
          </div>
          {leaderboard.map((rep, i) => (
            <div key={rep.userId} className="flex items-center py-1.5 text-sm">
              <span className="w-7 mr-1 text-base leading-none">
                {i < 3
                  ? MEDAL[i]
                  : <span className="text-gray-400 text-xs font-medium">{i + 1}</span>
                }
              </span>
              <span className="flex-1 font-medium text-gray-800 truncate">{rep.name}</span>
              <span className="w-14 text-right text-gray-500 tabular-nums">{rep.activitiesCount}</span>
              <span className="w-14 text-right text-gray-500 tabular-nums">{rep.dealsClosedCount}</span>
              <span className="w-20 text-right font-semibold text-emerald-700 tabular-nums">
                {fmtCurrency(rep.valueWon)}
              </span>
            </div>
          ))}
        </div>
      )}
    </WidgetCard>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Stalled Deals  (manager only)
// ─────────────────────────────────────────────────────────────────────────────

function StalledDealsWidget({
  deals,
  loading,
}: {
  deals:   DashboardSummary['stalledDeals']
  loading: boolean
}) {
  return (
    <WidgetCard title="⚠️ Stalled Deals" className="border-orange-200">
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3">
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-3 w-40" />
                <Skeleton className="h-3 w-24" />
              </div>
              <Skeleton className="h-5 w-14 rounded-full" />
            </div>
          ))}
        </div>
      ) : deals.length === 0 ? (
        <div className="flex h-32 items-center justify-center flex-col gap-2">
          <span className="text-2xl">🎉</span>
          <p className="text-sm text-gray-400">No stalled deals — great cadence!</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {deals.map((deal) => (
            <div key={deal.id} className="flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-800 truncate">{deal.name}</p>
                <p className="text-[11px] text-gray-400 truncate">
                  {[deal.stageName, deal.ownerName].filter(Boolean).join(' · ')}
                </p>
              </div>
              <span className={[
                'flex-shrink-0 px-2 py-0.5 rounded-full text-xs font-bold',
                deal.lastActivityDays >= 30
                  ? 'bg-red-100 text-red-700'
                  : 'bg-orange-100 text-orange-700',
              ].join(' ')}>
                {deal.lastActivityDays}d stale
              </span>
            </div>
          ))}
        </div>
      )}
    </WidgetCard>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Error Banner
// ─────────────────────────────────────────────────────────────────────────────

function ErrorBanner({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex items-center gap-4 rounded-xl border border-red-200 bg-red-50 px-5 py-4">
      <span className="text-lg flex-shrink-0">⚠️</span>
      <p className="flex-1 text-sm text-red-700">{message}</p>
      <button
        onClick={onRetry}
        className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700 transition-colors"
      >
        Retry
      </button>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// DashboardPage
// ─────────────────────────────────────────────────────────────────────────────

export default function DashboardPage() {
  const { user }  = useAuth()
  const isManager = user?.role === 'ADMIN' || user?.role === 'MANAGER'

  const [range,   setRange]   = useState<DashboardRange>('last30')
  const [data,    setData]    = useState<DashboardSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState<string | null>(null)

  const fetchDashboard = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    setError(null)
    try {
      const res = await api.get<{ data: DashboardSummary }>(
        `/dashboard/summary?range=${range}`,
      )
      setData(res.data.data)
    } catch (e) {
      setError((e as Error).message ?? 'Failed to load dashboard')
    } finally {
      if (!silent) setLoading(false)
    }
  }, [range])

  // Full load when range changes; silent background refresh every 5 min
  useEffect(() => {
    void fetchDashboard(false)
    const timer = setInterval(() => { void fetchDashboard(true) }, REFRESH_MS)
    return () => clearInterval(timer)
  }, [fetchDashboard])

  return (
    <div className="px-6 py-6 space-y-6 max-w-screen-2xl mx-auto">

      {/* ── Header ── */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Dashboard</h1>
          <p className="mt-0.5 text-sm text-gray-500">
            Welcome back, {user?.firstName ?? 'there'}.{' '}
            <span className="text-gray-400">
              Updated {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          </p>
        </div>
        <RangePicker value={range} onChange={setRange} />
      </div>

      {/* ── Error banner ── */}
      {error && !loading && (
        <ErrorBanner message={error} onRetry={() => void fetchDashboard(false)} />
      )}

      {/* ── Row 1: KPI Cards ── */}
      <KpiRow kpis={data?.kpis ?? null} loading={loading} />

      {/* ── Row 2: Pipeline Funnel (60%) + Hot Leads (40%) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <div className="lg:col-span-3">
          <PipelineFunnelWidget funnel={data?.pipelineFunnel ?? []} loading={loading} />
        </div>
        <div className="lg:col-span-2">
          <HotLeadsWidget leads={data?.hotLeads ?? []} loading={loading} />
        </div>
      </div>

      {/* ── Row 3: Activity Feed (50%) + My Tasks Today (50%) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ActivityFeedWidget activities={data?.activityFeed ?? []} loading={loading} />
        <MyTasksWidget tasks={data?.myTasksToday ?? []} loading={loading} />
      </div>

      {/* ── Row 4: Manager-only widgets ── */}
      {isManager && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <RepLeaderboardWidget leaderboard={data?.repLeaderboard ?? []} loading={loading} />
          <StalledDealsWidget deals={data?.stalledDeals ?? []} loading={loading} />
        </div>
      )}

    </div>
  )
}
