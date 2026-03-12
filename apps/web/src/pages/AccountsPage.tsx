import { useState, useEffect, useRef, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Account {
  id: string
  name: string
  domain: string | null
  industry: string | null
  size: string | null
  location: string | null
  contactCount: number
  dealCount: number
  totalDealValue: number
  createdAt: string
}

interface Meta {
  total: number
  page: number
  limit: number
  pages: number
}

const ACCOUNT_SIZES = ['SOLO', 'SMALL', 'MEDIUM', 'LARGE', 'ENTERPRISE'] as const

const SIZE_LABEL: Record<string, string> = {
  SOLO: 'Solo',
  SMALL: 'Small (2–10)',
  MEDIUM: 'Medium (11–100)',
  LARGE: 'Large (101–1000)',
  ENTERPRISE: 'Enterprise',
}

function formatCurrency(value: number) {
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`
  return `$${value.toFixed(0)}`
}

// ---------------------------------------------------------------------------
// New Account Modal
// ---------------------------------------------------------------------------

interface NewAccountModalProps {
  onClose: () => void
  onCreated: () => void
}

function NewAccountModal({ onClose, onCreated }: NewAccountModalProps) {
  const [form, setForm] = useState({ name: '', domain: '', industry: '', website: '', size: '' })
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  function set(field: keyof typeof form, value: string) {
    setForm((f) => ({ ...f, [field]: value }))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.name.trim()) { setErr('Company name is required'); return }
    setSaving(true)
    setErr(null)
    try {
      await api.post('/accounts', {
        name: form.name.trim(),
        domain: form.domain.trim() || null,
        industry: form.industry.trim() || null,
        website: form.website.trim() || null,
        size: form.size || null,
      })
      onCreated()
    } catch (e: unknown) {
      const msg = (e as { response?: { data?: { error?: string } } }).response?.data?.error
      setErr(msg ?? 'Failed to create account')
    } finally {
      setSaving(false)
    }
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const inputCls =
    'block w-full rounded border border-gray-300 px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="text-base font-semibold text-gray-900">New Account</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">✕</button>
        </div>
        <form onSubmit={submit} className="p-5 space-y-3">
          {err && (
            <div className="rounded bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">{err}</div>
          )}
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Company Name *</label>
            <input className={inputCls} value={form.name} onChange={(e) => set('name', e.target.value)} autoFocus />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Domain</label>
              <input className={inputCls} placeholder="acme.com" value={form.domain} onChange={(e) => set('domain', e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Industry</label>
              <input className={inputCls} value={form.industry} onChange={(e) => set('industry', e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Website</label>
              <input type="url" className={inputCls} placeholder="https://…" value={form.website} onChange={(e) => set('website', e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Size</label>
              <select
                className={inputCls}
                value={form.size}
                onChange={(e) => set('size', e.target.value)}
              >
                <option value="">— Select —</option>
                {ACCOUNT_SIZES.map((s) => (
                  <option key={s} value={s}>{SIZE_LABEL[s]}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="px-3 py-1.5 text-sm text-gray-600 hover:text-gray-900">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-1.5 text-sm font-medium bg-indigo-600 text-white rounded hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Create'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------

const PAGE_SIZE = 20

export default function AccountsPage() {
  const navigate = useNavigate()
  const [accounts, setAccounts]   = useState<Account[]>([])
  const [meta, setMeta]           = useState<Meta>({ total: 0, page: 1, limit: PAGE_SIZE, pages: 1 })
  const [loading, setLoading]     = useState(true)
  const [search, setSearch]       = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [filterIndustry, setFilterIndustry] = useState('')
  const [filterSize, setFilterSize] = useState('')
  const [page, setPage]           = useState(1)
  const [showNew, setShowNew]     = useState(false)

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      setDebouncedSearch(search)
      setPage(1)
    }, 300)
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current) }
  }, [search])

  const fetchAccounts = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) })
      if (debouncedSearch) params.set('search', debouncedSearch)
      if (filterIndustry) params.set('industry', filterIndustry)
      if (filterSize) params.set('size', filterSize)

      const res = await api.get<{ data: { accounts: Account[]; meta: Meta }; error: string | null }>(
        `/accounts?${params}`,
      )
      setAccounts(res.data.data.accounts)
      setMeta(res.data.data.meta)
    } catch {
      setAccounts([])
    } finally {
      setLoading(false)
    }
  }, [page, debouncedSearch, filterIndustry, filterSize])

  useEffect(() => { fetchAccounts() }, [fetchAccounts])

  function handleDelete(e: React.MouseEvent, id: string) {
    e.stopPropagation()
    if (!window.confirm('Delete this account?')) return
    api.delete(`/accounts/${id}`).then(fetchAccounts)
  }

  return (
    <div className="px-6 py-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">Accounts</h1>
          <p className="text-sm text-gray-500 mt-0.5">{meta.total} total</p>
        </div>
        <button
          onClick={() => setShowNew(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-700"
        >
          + New Account
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <input
          type="search"
          placeholder="Search name, domain…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="flex-1 min-w-[200px] max-w-xs rounded border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <input
          type="text"
          placeholder="Industry"
          value={filterIndustry}
          onChange={(e) => { setFilterIndustry(e.target.value); setPage(1) }}
          className="rounded border border-gray-300 px-3 py-1.5 text-sm w-36 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <select
          value={filterSize}
          onChange={(e) => { setFilterSize(e.target.value); setPage(1) }}
          className="rounded border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="">All sizes</option>
          {ACCOUNT_SIZES.map((s) => <option key={s} value={s}>{SIZE_LABEL[s]}</option>)}
        </select>
      </div>

      {/* Table */}
      <div className="rounded-lg border border-gray-200 bg-white overflow-hidden">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Company</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Industry</th>
              <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Size</th>
              <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider"># Contacts</th>
              <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Deal Value</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {loading && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-gray-400">Loading…</td>
              </tr>
            )}
            {!loading && accounts.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-gray-400">No accounts found</td>
              </tr>
            )}
            {accounts.map((a) => (
              <tr
                key={a.id}
                onClick={() => navigate(`/accounts/${a.id}`)}
                className="hover:bg-gray-50 cursor-pointer transition-colors"
              >
                <td className="px-4 py-3">
                  <div>
                    <p className="text-sm font-medium text-gray-900">{a.name}</p>
                    {a.domain && <p className="text-xs text-gray-400">{a.domain}</p>}
                  </div>
                </td>
                <td className="px-4 py-3 text-sm text-gray-600">{a.industry ?? '—'}</td>
                <td className="px-4 py-3 text-sm text-gray-500">
                  {a.size ? SIZE_LABEL[a.size] ?? a.size : '—'}
                </td>
                <td className="px-4 py-3 text-sm text-gray-700 text-right">{a.contactCount}</td>
                <td className="px-4 py-3 text-sm text-gray-700 text-right">
                  {a.totalDealValue > 0 ? formatCurrency(a.totalDealValue) : '—'}
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    onClick={(e) => handleDelete(e, a.id)}
                    className="text-xs text-gray-400 hover:text-red-600 px-2 py-1 rounded hover:bg-red-50 transition-colors"
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {meta.pages > 1 && (
        <div className="mt-4 flex items-center justify-between text-sm text-gray-500">
          <span>
            Showing {(meta.page - 1) * meta.limit + 1}–
            {Math.min(meta.page * meta.limit, meta.total)} of {meta.total}
          </span>
          <div className="flex gap-1">
            <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-2 py-1 rounded border border-gray-200 disabled:opacity-40 hover:bg-gray-50">‹</button>
            {[...Array(Math.min(meta.pages, 7))].map((_, i) => {
              const p = i + 1
              return (
                <button
                  key={p}
                  onClick={() => setPage(p)}
                  className={`px-2.5 py-1 rounded border ${p === page ? 'bg-indigo-600 text-white border-indigo-600' : 'border-gray-200 hover:bg-gray-50'}`}
                >
                  {p}
                </button>
              )
            })}
            <button disabled={page >= meta.pages} onClick={() => setPage((p) => p + 1)} className="px-2 py-1 rounded border border-gray-200 disabled:opacity-40 hover:bg-gray-50">›</button>
          </div>
        </div>
      )}

      {showNew && (
        <NewAccountModal
          onClose={() => setShowNew(false)}
          onCreated={() => { setShowNew(false); fetchAccounts() }}
        />
      )}
    </div>
  )
}
