import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import QuickAddModal from '../components/leads/QuickAddModal'
import ImportWizard from '../components/leads/ImportWizard'

// ---------- Types ----------

interface ScoreBreakdown {
  profile:    number
  engagement: number
  recency:    number
  pipeline:   number
  total:      number
}

interface Lead {
  id: string
  firstName: string
  lastName: string
  email: string
  company?: string | null
  source?: string | null
  status: string
  score: number
  temperature: 'HOT' | 'WARM' | 'COLD'
  assignedTo?: { id: string; firstName: string; lastName: string } | null
  createdAt: string
}

interface PaginationMeta {
  total: number
  page: number
  pageSize: number
  totalPages: number
}

// ---------- Badge helpers ----------

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    NEW: 'bg-gray-100 text-gray-700',
    CONTACTED: 'bg-blue-100 text-blue-700',
    QUALIFIED: 'bg-green-100 text-green-700',
    UNQUALIFIED: 'bg-red-100 text-red-700',
    CONVERTED: 'bg-purple-100 text-purple-700',
  }
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${styles[status] ?? 'bg-gray-100 text-gray-600'}`}>
      {status}
    </span>
  )
}

function ScoreBadge({ score, temperature, leadId }: { score: number; temperature: string; leadId: string }) {
  const styles: Record<string, string> = {
    HOT: 'bg-red-100 text-red-700',
    WARM: 'bg-amber-100 text-amber-700',
    COLD: 'bg-blue-100 text-blue-700',
  }
  const emoji: Record<string, string> = { HOT: '🔥', WARM: '☀️', COLD: '❄️' }

  const [showTooltip, setShowTooltip] = useState(false)
  const [breakdown, setBreakdown] = useState<ScoreBreakdown | null>(null)
  const cacheRef = useRef<ScoreBreakdown | null>(null)

  async function handleMouseEnter() {
    setShowTooltip(true)
    if (cacheRef.current) return
    try {
      const res = await api.get<{ data: ScoreBreakdown | null; error: string | null }>(
        `/leads/${leadId}/score-breakdown`,
      )
      if (res.data.data) {
        cacheRef.current = res.data.data
        setBreakdown(res.data.data)
      }
    } catch { /* ignore */ }
  }

  return (
    <span
      className="relative"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={() => setShowTooltip(false)}
    >
      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium cursor-default ${styles[temperature] ?? 'bg-gray-100 text-gray-600'}`}>
        {emoji[temperature]}{score}
      </span>
      {showTooltip && (
        <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 z-50 w-48 rounded-lg bg-gray-900 px-3 py-2 shadow-lg text-xs text-white pointer-events-none">
          <div className="font-semibold mb-1.5 text-gray-200">Score Breakdown</div>
          {breakdown ? (
            <div className="space-y-1">
              <div className="flex justify-between"><span className="text-gray-400">Profile</span><span>{breakdown.profile}/20</span></div>
              <div className="flex justify-between"><span className="text-gray-400">Engagement</span><span>{breakdown.engagement}/35</span></div>
              <div className="flex justify-between"><span className="text-gray-400">Recency</span><span>{breakdown.recency}/25</span></div>
              <div className="flex justify-between"><span className="text-gray-400">Pipeline</span><span>{breakdown.pipeline}/20</span></div>
              <div className="flex justify-between border-t border-gray-700 pt-1 mt-1 font-semibold">
                <span>Total</span><span>{breakdown.total}/100</span>
              </div>
            </div>
          ) : (
            <div className="text-gray-400">Loading…</div>
          )}
          <div className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-gray-900" />
        </div>
      )}
    </span>
  )
}

// ---------- Pagination ----------

function Pagination({ meta, onPage }: { meta: PaginationMeta; onPage: (p: number) => void }) {
  const { page, totalPages, total, pageSize } = meta
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, total)

  const pages: (number | '…')[] = []
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i++) pages.push(i)
  } else {
    pages.push(1)
    if (page > 3) pages.push('…')
    for (let i = Math.max(2, page - 1); i <= Math.min(totalPages - 1, page + 1); i++) pages.push(i)
    if (page < totalPages - 2) pages.push('…')
    pages.push(totalPages)
  }

  return (
    <div className="flex items-center justify-between border-t border-gray-200 px-4 py-3">
      <p className="text-sm text-gray-500">
        Showing <span className="font-medium">{from}</span>–<span className="font-medium">{to}</span> of{' '}
        <span className="font-medium">{total}</span> leads
      </p>
      <div className="flex items-center gap-1">
        <button
          disabled={page === 1}
          onClick={() => onPage(page - 1)}
          className="rounded px-2 py-1 text-sm text-gray-600 hover:bg-gray-100 disabled:opacity-40"
        >
          Prev
        </button>
        {pages.map((p, i) =>
          p === '…' ? (
            <span key={`ellipsis-${i}`} className="px-1 text-gray-400">…</span>
          ) : (
            <button
              key={p}
              onClick={() => onPage(p as number)}
              className={`h-7 w-7 rounded text-sm ${page === p ? 'bg-indigo-600 text-white' : 'text-gray-700 hover:bg-gray-100'}`}
            >
              {p}
            </button>
          ),
        )}
        <button
          disabled={page === totalPages || totalPages === 0}
          onClick={() => onPage(page + 1)}
          className="rounded px-2 py-1 text-sm text-gray-600 hover:bg-gray-100 disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </div>
  )
}

// ---------- Main Page ----------

const STATUSES = ['NEW', 'CONTACTED', 'QUALIFIED', 'UNQUALIFIED', 'CONVERTED']
const SOURCES = ['WEBSITE', 'COLD_OUTREACH', 'REFERRAL', 'SOCIAL_MEDIA', 'EVENT', 'PAID_AD', 'PARTNER', 'OTHER']
const PAGE_SIZE = 20

export default function LeadsPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const canFilterByAssignee = user?.role === 'ADMIN' || user?.role === 'MANAGER'

  const [leads, setLeads] = useState<Lead[]>([])
  const [meta, setMeta] = useState<PaginationMeta>({ total: 0, page: 1, pageSize: PAGE_SIZE, totalPages: 0 })
  const [loading, setLoading] = useState(false)
  const [fetchError, setFetchError] = useState<string | null>(null)

  // Filters
  const [status, setStatus] = useState('')
  const [source, setSource] = useState('')
  const [assignedTo, setAssignedTo] = useState('')
  const [search, setSearch] = useState('')
  const [scoreMin, setScoreMin] = useState(0)
  const [scoreMax, setScoreMax] = useState(100)
  const [page, setPage] = useState(1)

  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [debouncedSearch, setDebouncedSearch] = useState('')

  // Modals
  const [showQuickAdd, setShowQuickAdd] = useState(false)
  const [showImport, setShowImport] = useState(false)

  useEffect(() => {
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current)
    searchDebounceRef.current = setTimeout(() => {
      setDebouncedSearch(search)
      setPage(1)
    }, 300)
    return () => {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current)
    }
  }, [search])

  const fetchLeads = useCallback(async () => {
    setLoading(true)
    setFetchError(null)
    try {
      const params = new URLSearchParams()
      params.set('page', String(page))
      params.set('pageSize', String(PAGE_SIZE))
      if (status) params.set('status', status)
      if (source) params.set('source', source)
      if (assignedTo) params.set('assignedTo', assignedTo)
      if (debouncedSearch) params.set('search', debouncedSearch)
      if (scoreMin > 0) params.set('scoreMin', String(scoreMin))
      if (scoreMax < 100) params.set('scoreMax', String(scoreMax))

      const res = await api.get<{ data: { leads: Lead[]; meta: PaginationMeta } | null; error: string | null }>(
        `/leads?${params.toString()}`,
      )

      if (res.data.error) {
        setFetchError(res.data.error)
      } else {
        setLeads(res.data.data?.leads ?? [])
        setMeta(res.data.data?.meta ?? { total: 0, page: 1, pageSize: PAGE_SIZE, totalPages: 0 })
      }
    } catch {
      setFetchError('Failed to load leads')
    } finally {
      setLoading(false)
    }
  }, [page, status, source, assignedTo, debouncedSearch, scoreMin, scoreMax])

  useEffect(() => {
    fetchLeads()
  }, [fetchLeads])

  async function handleDelete(e: React.MouseEvent, id: string) {
    e.stopPropagation()
    if (!confirm('Delete this lead?')) return
    try {
      await api.delete(`/leads/${id}`)
      fetchLeads()
    } catch {
      alert('Failed to delete lead')
    }
  }

  function resetFilters() {
    setStatus('')
    setSource('')
    setAssignedTo('')
    setSearch('')
    setScoreMin(0)
    setScoreMax(100)
    setPage(1)
  }

  const hasFilters = !!(status || source || assignedTo || debouncedSearch || scoreMin > 0 || scoreMax < 100)

  return (
    <div className="flex flex-col h-full">
      {/* Page Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
        <h1 className="text-xl font-semibold text-gray-900">Leads</h1>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowImport(true)}
            className="flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
            </svg>
            Import CSV
          </button>
          <button
            onClick={() => setShowQuickAdd(true)}
            className="flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
            </svg>
            New Lead
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-end gap-3 border-b border-gray-200 bg-gray-50 px-6 py-3">
        <div className="relative">
          <svg className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
          </svg>
          <input
            type="text"
            placeholder="Search name, email, company…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded-md border border-gray-300 bg-white py-1.5 pl-8 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 w-56"
          />
        </div>

        <select
          value={status}
          onChange={(e) => { setStatus(e.target.value); setPage(1) }}
          className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="">All Statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>

        <select
          value={source}
          onChange={(e) => { setSource(e.target.value); setPage(1) }}
          className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="">All Sources</option>
          {SOURCES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
        </select>

        {canFilterByAssignee && (
          <select
            value={assignedTo}
            onChange={(e) => { setAssignedTo(e.target.value); setPage(1) }}
            className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="">All Assignees</option>
            <option value="me">Assigned to Me</option>
          </select>
        )}

        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-500 whitespace-nowrap">Score</span>
          <div className="flex items-center gap-1">
            <input
              type="range"
              min={0}
              max={100}
              value={scoreMin}
              onChange={(e) => { setScoreMin(Number(e.target.value)); setPage(1) }}
              className="w-20 accent-indigo-600"
            />
            <span className="text-xs text-gray-600 w-6 text-center">{scoreMin}</span>
          </div>
          <span className="text-xs text-gray-400">–</span>
          <div className="flex items-center gap-1">
            <input
              type="range"
              min={0}
              max={100}
              value={scoreMax}
              onChange={(e) => { setScoreMax(Number(e.target.value)); setPage(1) }}
              className="w-20 accent-indigo-600"
            />
            <span className="text-xs text-gray-600 w-6 text-center">{scoreMax}</span>
          </div>
        </div>

        {hasFilters && (
          <button
            onClick={resetFilters}
            className="text-xs text-gray-500 hover:text-gray-800 underline"
          >
            Clear filters
          </button>
        )}
      </div>

      {/* Table */}
      <div className="flex-1 overflow-auto">
        {fetchError && (
          <div className="m-4 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">{fetchError}</div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-16">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-indigo-200 border-t-indigo-600" />
          </div>
        ) : leads.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-gray-400">
            <svg className="mb-3 h-10 w-10" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
            </svg>
            <p className="text-sm font-medium">No leads found</p>
            {hasFilters && <p className="mt-1 text-xs">Try adjusting your filters</p>}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 sticky top-0">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wide">Name</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wide">Company</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wide">Email</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wide">Status</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wide">Source</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wide">Score</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wide">Assigned To</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 uppercase tracking-wide">Created</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {leads.map((lead) => (
                <tr
                  key={lead.id}
                  onClick={() => navigate(`/leads/${lead.id}`)}
                  className="cursor-pointer hover:bg-blue-50 transition-colors"
                >
                  <td className="px-4 py-3 font-medium text-gray-900 whitespace-nowrap">
                    {lead.firstName} {lead.lastName}
                  </td>
                  <td className="px-4 py-3 text-gray-600 max-w-[140px] truncate">
                    {lead.company ?? <span className="text-gray-300">—</span>}
                  </td>
                  <td className="px-4 py-3 text-gray-600 max-w-[180px] truncate">{lead.email}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={lead.status} />
                  </td>
                  <td className="px-4 py-3 text-gray-500 text-xs">
                    {lead.source ? lead.source.replace(/_/g, ' ') : <span className="text-gray-300">—</span>}
                  </td>
                  <td className="px-4 py-3">
                    <ScoreBadge score={lead.score} temperature={lead.temperature} leadId={lead.id} />
                  </td>
                  <td className="px-4 py-3 text-gray-600 text-xs">
                    {lead.assignedTo
                      ? `${lead.assignedTo.firstName} ${lead.assignedTo.lastName}`
                      : <span className="text-gray-300">Unassigned</span>}
                  </td>
                  <td className="px-4 py-3 text-gray-500 text-xs whitespace-nowrap">
                    {new Date(lead.createdAt).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3">
                    <button
                      onClick={(e) => handleDelete(e, lead.id)}
                      className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-500"
                      title="Delete"
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
                      </svg>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Pagination */}
      {!loading && leads.length > 0 && (
        <Pagination meta={meta} onPage={(p) => setPage(p)} />
      )}

      {/* Modals */}
      {showQuickAdd && (
        <QuickAddModal
          onClose={() => setShowQuickAdd(false)}
          onCreated={() => {
            setShowQuickAdd(false)
            fetchLeads()
          }}
        />
      )}
      {showImport && (
        <ImportWizard
          onClose={() => setShowImport(false)}
          onImported={() => {
            setShowImport(false)
            fetchLeads()
          }}
        />
      )}
    </div>
  )
}
