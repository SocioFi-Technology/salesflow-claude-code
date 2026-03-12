import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import { ActivityTimeline } from '../components/common/ActivityTimeline'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface StageOption {
  id: string; name: string; probability: number; color: string | null; order: number
}
interface PipelineOption {
  id: string; name: string; stages: StageOption[]
}

interface Deal {
  id: string
  title: string
  value: number
  currency: string
  probability: number
  expectedCloseDate: string | null
  closedAt: string | null
  lostReason?: string | null
  stageEnteredAt: string | null
  createdAt: string
  updatedAt: string
  contact: { id: string; firstName: string; lastName: string } | null
  account: { id: string; name: string } | null
  stage: { id: string; name: string; probability: number; color: string | null } | null
  pipeline: { id: string; name: string } | null
  owner: { id: string; firstName: string; lastName: string } | null
}

interface ContactOption {
  id: string; firstName: string; lastName: string; email?: string | null; company?: string | null
}
interface AccountOption { id: string; name: string }

interface EditForm {
  title: string
  value: number | ''
  currency: string
  probability: number | ''
  expectedCloseDate: string
  stageId: string
  lostReason: string
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatCurrency(v: number, currency = 'USD') {
  return new Intl.NumberFormat('en-US', {
    style: 'currency', currency, maximumFractionDigits: 0,
  }).format(v)
}

function formatDate(iso: string | null) {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric',
  })
}

function toDateInput(iso: string | null): string {
  if (!iso) return ''
  return iso.slice(0, 10)
}

const AVATAR_COLORS = [
  'bg-indigo-500', 'bg-purple-500', 'bg-pink-500',
  'bg-rose-500',   'bg-amber-500',  'bg-teal-500',
]
function avatarColor(id: string) {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return AVATAR_COLORS[h % AVATAR_COLORS.length]
}

function daysInStage(iso: string | null): number {
  if (!iso) return 0
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs text-gray-500 mb-1">{label}</label>
      {children}
    </div>
  )
}

function ReadField({
  label, value, children,
}: { label: string; value?: string | null; children?: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs text-gray-500">{label}</p>
      {children ?? (
        <p className="text-sm font-medium text-gray-800">
          {value ?? <span className="text-gray-300">—</span>}
        </p>
      )}
    </div>
  )
}

function ChevronRight() {
  return (
    <svg className="h-4 w-4 text-gray-400 flex-shrink-0" fill="none" viewBox="0 0 24 24"
      stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Log modal
// ---------------------------------------------------------------------------

const LOG_TYPES = ['NOTE', 'CALL', 'EMAIL', 'MEETING'] as const
type LogType = typeof LOG_TYPES[number]

const LOG_META: Record<LogType, { icon: string; label: string }> = {
  NOTE:    { icon: '📝', label: 'Note' },
  CALL:    { icon: '📞', label: 'Call' },
  EMAIL:   { icon: '✉️',  label: 'Email' },
  MEETING: { icon: '🗓️', label: 'Meeting' },
}

interface LogModalProps {
  type: LogType
  dealId: string
  onClose: () => void
  onLogged: () => void
}

function LogModal({ type, dealId, onClose, onLogged }: LogModalProps) {
  const [body, setBody] = useState('')
  const [direction, setDirection] = useState<'OUTBOUND' | 'INBOUND'>('OUTBOUND')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  async function submit() {
    if (!body.trim()) return
    setSaving(true)
    setError(null)
    try {
      await api.post('/activities', {
        type,
        body: body.trim(),
        relatedId: dealId,
        relatedType: 'DEAL',
        ...(type === 'CALL' || type === 'EMAIL' ? { direction } : {}),
      })
      onLogged()
    } catch (err: unknown) {
      setError(
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Failed to save',
      )
    } finally {
      setSaving(false)
    }
  }

  const meta = LOG_META[type]

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/30" onClick={onClose} />
      <div className="fixed z-50 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-white rounded-xl shadow-2xl w-full max-w-md p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-gray-900">
            {meta.icon} Log {meta.label}
          </h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">
            ✕
          </button>
        </div>

        {(type === 'CALL' || type === 'EMAIL') && (
          <div className="flex gap-2 mb-3">
            {(['OUTBOUND', 'INBOUND'] as const).map((d) => (
              <button
                key={d}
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

        <textarea
          autoFocus
          rows={4}
          className="block w-full rounded border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500 resize-none"
          placeholder={type === 'NOTE' ? 'Add a note…' : `Log ${meta.label.toLowerCase()} details…`}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && e.metaKey) submit() }}
        />
        {error && <p className="mt-1 text-xs text-red-600">{error}</p>}

        <div className="flex justify-end gap-2 mt-3">
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-100 rounded"
          >
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={saving || !body.trim()}
            className="px-4 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded hover:bg-indigo-700 disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------
// Contact picker (autocomplete)
// ---------------------------------------------------------------------------

interface ContactPickerProps {
  value: Deal['contact']
  onChange: (c: ContactOption | null) => void
}

function ContactPicker({ value, onChange }: ContactPickerProps) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<ContactOption[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout>>()

  useEffect(() => {
    clearTimeout(debounceRef.current)
    if (query.length < 1) { setResults([]); return }
    debounceRef.current = setTimeout(async () => {
      setLoading(true)
      try {
        const res = await api.get<{ data: { contacts: ContactOption[] } }>(
          `/contacts?limit=10&search=${encodeURIComponent(query)}`,
        )
        setResults(res.data.data?.contacts ?? [])
      } catch { setResults([]) }
      finally { setLoading(false) }
    }, 300)
    return () => clearTimeout(debounceRef.current)
  }, [query])

  if (value) {
    return (
      <div className="flex items-center gap-2">
        <span className="text-sm font-medium text-gray-800">
          {value.firstName} {value.lastName}
        </span>
        <button
          onClick={() => onChange(null)}
          className="text-xs text-gray-400 hover:text-red-500"
          title="Remove"
        >
          ✕
        </button>
      </div>
    )
  }

  return (
    <div className="relative">
      <input
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="Search contacts…"
        className="block w-full rounded border border-gray-300 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
      />
      {open && (results.length > 0 || loading) && (
        <div className="absolute z-20 mt-0.5 w-full bg-white border border-gray-200 rounded shadow-lg max-h-40 overflow-y-auto">
          {loading && <div className="px-3 py-2 text-xs text-gray-400">Searching…</div>}
          {results.map((c) => (
            <button
              key={c.id}
              onMouseDown={() => { onChange(c); setQuery(''); setOpen(false) }}
              className="block w-full text-left px-3 py-2 text-sm hover:bg-gray-50"
            >
              {c.firstName} {c.lastName}
              {c.email && <span className="text-xs text-gray-400 ml-1">· {c.email}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Account picker (autocomplete)
// ---------------------------------------------------------------------------

interface AccountPickerProps {
  value: Deal['account']
  onChange: (a: AccountOption | null) => void
}

function AccountPicker({ value, onChange }: AccountPickerProps) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<AccountOption[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout>>()

  useEffect(() => {
    clearTimeout(debounceRef.current)
    if (query.length < 1) { setResults([]); return }
    debounceRef.current = setTimeout(async () => {
      setLoading(true)
      try {
        const res = await api.get<{ data: { accounts: AccountOption[] } }>(
          `/accounts?limit=10&search=${encodeURIComponent(query)}`,
        )
        setResults(res.data.data?.accounts ?? [])
      } catch { setResults([]) }
      finally { setLoading(false) }
    }, 300)
    return () => clearTimeout(debounceRef.current)
  }, [query])

  if (value) {
    return (
      <div className="flex items-center gap-2">
        <span className="text-sm font-medium text-gray-800">{value.name}</span>
        <button
          onClick={() => onChange(null)}
          className="text-xs text-gray-400 hover:text-red-500"
          title="Remove"
        >
          ✕
        </button>
      </div>
    )
  }

  return (
    <div className="relative">
      <input
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="Search accounts…"
        className="block w-full rounded border border-gray-300 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
      />
      {open && (results.length > 0 || loading) && (
        <div className="absolute z-20 mt-0.5 w-full bg-white border border-gray-200 rounded shadow-lg max-h-40 overflow-y-auto">
          {loading && <div className="px-3 py-2 text-xs text-gray-400">Searching…</div>}
          {results.map((a) => (
            <button
              key={a.id}
              onMouseDown={() => { onChange(a); setQuery(''); setOpen(false) }}
              className="block w-full text-left px-3 py-2 text-sm hover:bg-gray-50"
            >
              {a.name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------

export default function DealDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()

  const [deal, setDeal] = useState<Deal | null>(null)
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState<string | null>(null)

  const [pipeline, setPipeline] = useState<PipelineOption | null>(null)

  // Edit state
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<EditForm>({
    title: '', value: '', currency: 'USD', probability: '',
    expectedCloseDate: '', stageId: '', lostReason: '',
  })
  const [formContact, setFormContact] = useState<Deal['contact']>(null)
  const [formAccount, setFormAccount] = useState<Deal['account']>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  // Activity log modal
  const [logModal, setLogModal] = useState<LogType | null>(null)
  const [activityKey, setActivityKey] = useState(0)

  // ------------------------------------------------------------------
  // Data fetching
  // ------------------------------------------------------------------

  const fetchDeal = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setFetchError(null)
    try {
      const res = await api.get<{ data: Deal | null; error: string | null }>(`/deals/${id}`)
      if (res.data.error || !res.data.data) {
        setFetchError(res.data.error ?? 'Not found')
        return
      }
      const d = res.data.data
      setDeal(d)
      setForm({
        title: d.title,
        value: d.value,
        currency: d.currency,
        probability: d.probability,
        expectedCloseDate: toDateInput(d.expectedCloseDate),
        stageId: d.stage?.id ?? '',
        lostReason: d.lostReason ?? '',
      })
      setFormContact(d.contact)
      setFormAccount(d.account)
    } catch {
      setFetchError('Failed to load deal')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => { fetchDeal() }, [fetchDeal])

  // Load pipeline once we know the deal's pipeline
  useEffect(() => {
    if (!deal?.pipeline?.id) return
    api.get<{ data: PipelineOption[] }>('/pipelines')
      .then((res) => {
        const found = (res.data.data ?? []).find((p) => p.id === deal.pipeline!.id)
        if (found) setPipeline(found)
      })
      .catch(() => {})
  }, [deal?.pipeline?.id])

  // ------------------------------------------------------------------
  // Save
  // ------------------------------------------------------------------

  async function handleSave() {
    if (!deal) return
    setSaving(true)
    setSaveError(null)
    try {
      // Stage change goes through the dedicated PATCH endpoint (logs activity, updates closedAt etc.)
      const stageChanged = form.stageId && form.stageId !== (deal.stage?.id ?? '')
      if (stageChanged) {
        await api.patch(`/deals/${deal.id}/stage`, { stageId: form.stageId })
      }
      // General field update
      await api.put(`/deals/${deal.id}`, {
        title:             form.title.trim()             || undefined,
        value:             form.value !== ''             ? Number(form.value)       : undefined,
        currency:          form.currency                 || undefined,
        probability:       form.probability !== ''       ? Number(form.probability) : undefined,
        expectedCloseDate: form.expectedCloseDate        || null,
        contactId:         formContact?.id               ?? null,
        accountId:         formAccount?.id               ?? null,
        lostReason:        form.lostReason.trim()        || undefined,
      })
      setEditing(false)
      fetchDeal()
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Failed to save'
      setSaveError(msg)
    } finally {
      setSaving(false)
    }
  }

  function cancelEdit() {
    if (!deal) return
    setEditing(false)
    setSaveError(null)
    setFormContact(deal.contact)
    setFormAccount(deal.account)
    setForm({
      title: deal.title,
      value: deal.value,
      currency: deal.currency,
      probability: deal.probability,
      expectedCloseDate: toDateInput(deal.expectedCloseDate),
      stageId: deal.stage?.id ?? '',
      lostReason: deal.lostReason ?? '',
    })
  }

  // ------------------------------------------------------------------
  // Derived
  // ------------------------------------------------------------------

  const isWon  = deal?.stage?.name === 'Closed Won'
  const isLost = deal?.stage?.name === 'Closed Lost'
  const isClosed = isWon || isLost

  // Pipeline stages for progress bar (exclude terminal stages)
  const progressStages = (pipeline?.stages ?? [])
    .filter((s) => s.name !== 'Closed Won' && s.name !== 'Closed Lost')
    .sort((a, b) => a.order - b.order)
  const currentProgressIdx = progressStages.findIndex((s) => s.id === deal?.stage?.id)

  const allStages = (pipeline?.stages ?? []).sort((a, b) => a.order - b.order)

  // ------------------------------------------------------------------
  // Loading / error states
  // ------------------------------------------------------------------

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-indigo-200 border-t-indigo-600" />
      </div>
    )
  }

  if (fetchError || !deal) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-gray-500">
        <p className="text-sm font-medium">{fetchError ?? 'Deal not found'}</p>
        <button
          onClick={() => navigate('/pipeline')}
          className="mt-3 text-sm text-indigo-600 hover:underline"
        >
          Back to Pipeline
        </button>
      </div>
    )
  }

  // ------------------------------------------------------------------
  // Render
  // ------------------------------------------------------------------

  return (
    <div className="mx-auto max-w-5xl px-4 py-6">

      {/* Breadcrumb */}
      <nav className="mb-4 flex items-center gap-1.5 text-sm text-gray-500 flex-wrap">
        <button onClick={() => navigate('/pipeline')} className="hover:text-gray-800 transition-colors">
          {deal.pipeline?.name ?? 'Pipeline'}
        </button>
        <ChevronRight />
        {deal.stage && (
          <>
            <span>{deal.stage.name}</span>
            <ChevronRight />
          </>
        )}
        <span className="text-gray-900 font-medium truncate max-w-xs">{deal.title}</span>
      </nav>

      {/* ── Status banner ─────────────────────────────────────────────── */}
      {isWon && (
        <div className="mb-5 flex items-center gap-3 rounded-xl bg-green-50 border border-green-200 px-5 py-3">
          <span className="text-2xl flex-shrink-0">🏆</span>
          <div>
            <p className="text-sm font-semibold text-green-800">Deal Won</p>
            <p className="text-xs text-green-600">Closed {formatDate(deal.closedAt)}</p>
          </div>
        </div>
      )}

      {isLost && (
        <div className="mb-5 rounded-xl bg-red-50 border border-red-200 px-5 py-3">
          <div className="flex items-center gap-3 mb-1">
            <span className="text-2xl flex-shrink-0">❌</span>
            <div>
              <p className="text-sm font-semibold text-red-800">Deal Lost</p>
              <p className="text-xs text-red-600">Closed {formatDate(deal.closedAt)}</p>
            </div>
          </div>
          {editing ? (
            <div className="mt-2">
              <label className="text-xs font-medium text-red-700">Lost reason</label>
              <input
                value={form.lostReason}
                onChange={(e) => setForm((f) => ({ ...f, lostReason: e.target.value }))}
                placeholder="Why was this deal lost?"
                className="mt-1 block w-full rounded border border-red-300 px-2 py-1 text-sm bg-white focus:outline-none focus:ring-1 focus:ring-red-400"
              />
            </div>
          ) : (
            deal.lostReason && (
              <p className="text-sm text-red-700 mt-1">
                <span className="font-medium">Reason: </span>{deal.lostReason}
              </p>
            )
          )}
        </div>
      )}

      {!isClosed && progressStages.length > 1 && (
        <div className="mb-5 rounded-xl bg-white border border-gray-200 px-5 py-4">
          <p className="text-xs font-medium text-gray-400 uppercase tracking-wide mb-3">Stage progress</p>
          <div className="flex items-start">
            {progressStages.map((s, idx) => {
              const isActive = s.id === deal.stage?.id
              const isPast   = currentProgressIdx >= 0 && idx < currentProgressIdx
              const isConnectorFilled = idx > 0 && (isPast || isActive || idx <= currentProgressIdx)
              return (
                <div key={s.id} className="flex items-start flex-1 min-w-0">
                  {idx > 0 && (
                    <div className={[
                      'flex-1 h-0.5 mt-1.5',
                      isConnectorFilled ? 'bg-indigo-500' : 'bg-gray-200',
                    ].join(' ')} />
                  )}
                  <div className="flex flex-col items-center flex-shrink-0 px-0.5">
                    <div
                      className={[
                        'w-3 h-3 rounded-full border-2 transition-all',
                        isActive
                          ? 'bg-indigo-600 border-indigo-600 ring-2 ring-indigo-200 ring-offset-1'
                          : isPast
                          ? 'bg-indigo-500 border-indigo-500'
                          : 'bg-white border-gray-300',
                      ].join(' ')}
                    />
                    <span className={[
                      'text-xs mt-1.5 text-center leading-tight',
                      isActive ? 'text-indigo-700 font-semibold' : 'text-gray-400',
                    ].join(' ')} style={{ fontSize: '10px' }}>
                      {s.name}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* ── Page header ───────────────────────────────────────────────── */}
      <div className="flex items-start justify-between mb-6 gap-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold text-gray-900 truncate">{deal.title}</h1>
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            <span className="text-sm text-gray-600 font-medium">
              {formatCurrency(Number(deal.value), deal.currency)}
            </span>
            {deal.stage && (
              <span
                className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium text-white"
                style={{ backgroundColor: deal.stage.color ?? '#6366f1' }}
              >
                {deal.stage.name}
              </span>
            )}
            <span className="text-xs text-gray-400">{deal.probability}% probability</span>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          {editing ? (
            <>
              {saveError && <span className="text-xs text-red-600 max-w-32 truncate">{saveError}</span>}
              <button
                onClick={cancelEdit}
                className="rounded px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-100"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={saving}
                className="rounded bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </>
          ) : (
            <button
              onClick={() => setEditing(true)}
              className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              Edit
            </button>
          )}
        </div>
      </div>

      {/* ── Two-column grid ───────────────────────────────────────────── */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">

        {/* ── Left (2/3) ─────────────────────────────────────────────── */}
        <div className="lg:col-span-2 space-y-5">

          {/* Deal Details card */}
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
            <div className="border-b border-gray-100 px-5 py-3">
              <h2 className="text-sm font-semibold text-gray-700">Deal Details</h2>
            </div>
            <div className="px-5 py-4 grid grid-cols-2 gap-x-6 gap-y-4">
              {editing ? (
                <>
                  <div className="col-span-2">
                    <Field label="Title">
                      <input
                        value={form.title}
                        onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                        className="block w-full rounded border border-gray-300 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </Field>
                  </div>

                  <Field label="Value">
                    <div className="flex gap-1">
                      <select
                        value={form.currency}
                        onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))}
                        className="rounded border border-gray-300 px-1 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500 bg-white"
                      >
                        {['USD', 'EUR', 'GBP', 'CAD', 'AUD'].map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={0}
                        value={form.value}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, value: e.target.value === '' ? '' : Number(e.target.value) }))
                        }
                        className="block flex-1 min-w-0 rounded border border-gray-300 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </div>
                  </Field>

                  <Field label="Probability (%)">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={form.probability}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, probability: e.target.value === '' ? '' : Number(e.target.value) }))
                      }
                      className="block w-full rounded border border-gray-300 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </Field>

                  <Field label="Stage">
                    <select
                      value={form.stageId}
                      onChange={(e) => setForm((f) => ({ ...f, stageId: e.target.value }))}
                      className="block w-full rounded border border-gray-300 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500 bg-white"
                    >
                      {allStages.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </Field>

                  <Field label="Expected Close Date">
                    <input
                      type="date"
                      value={form.expectedCloseDate}
                      onChange={(e) => setForm((f) => ({ ...f, expectedCloseDate: e.target.value }))}
                      className="block w-full rounded border border-gray-300 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </Field>

                  <Field label="Contact">
                    <ContactPicker value={formContact} onChange={setFormContact} />
                  </Field>

                  <Field label="Account">
                    <AccountPicker value={formAccount} onChange={setFormAccount} />
                  </Field>
                </>
              ) : (
                <>
                  <ReadField label="Value"
                    value={formatCurrency(Number(deal.value), deal.currency)} />
                  <ReadField label="Probability"
                    value={`${deal.probability}%`} />
                  <ReadField label="Stage"
                    value={deal.stage?.name} />
                  <ReadField label="Pipeline"
                    value={deal.pipeline?.name} />
                  <ReadField label="Expected Close"
                    value={formatDate(deal.expectedCloseDate)} />
                  <ReadField label="Days in stage"
                    value={`${daysInStage(deal.stageEnteredAt)}d`} />

                  <ReadField label="Contact">
                    {deal.contact ? (
                      <button
                        onClick={() => navigate(`/contacts/${deal.contact!.id}`)}
                        className="text-sm font-medium text-indigo-600 hover:underline text-left"
                      >
                        {deal.contact.firstName} {deal.contact.lastName}
                      </button>
                    ) : (
                      <span className="text-sm text-gray-300">—</span>
                    )}
                  </ReadField>

                  <ReadField label="Account">
                    {deal.account ? (
                      <button
                        onClick={() => navigate(`/accounts/${deal.account!.id}`)}
                        className="text-sm font-medium text-indigo-600 hover:underline text-left"
                      >
                        {deal.account.name}
                      </button>
                    ) : (
                      <span className="text-sm text-gray-300">—</span>
                    )}
                  </ReadField>

                  {deal.closedAt && (
                    <ReadField label="Closed at" value={formatDate(deal.closedAt)} />
                  )}
                </>
              )}
            </div>
          </div>

          {/* Activity card */}
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
            <div className="border-b border-gray-100 px-5 py-3 flex items-center justify-between flex-wrap gap-2">
              <h2 className="text-sm font-semibold text-gray-700">Activity</h2>
              <div className="flex gap-1.5 flex-wrap">
                {LOG_TYPES.map((t) => (
                  <button
                    key={t}
                    onClick={() => setLogModal(t)}
                    className="flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-600 hover:bg-gray-50 hover:border-gray-300 transition-colors"
                  >
                    <span aria-hidden>{LOG_META[t].icon}</span>
                    {t[0] + t.slice(1).toLowerCase()}
                  </button>
                ))}
              </div>
            </div>
            <div className="px-5 py-4">
              <ActivityTimeline
                key={activityKey}
                relatedId={id!}
                relatedType="DEAL"
              />
            </div>
          </div>
        </div>

        {/* ── Right (1/3) ────────────────────────────────────────────── */}
        <div className="space-y-4">

          {/* AI Score — stub for S14 */}
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm px-5 py-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">AI Score</h2>
              <button
                disabled
                className="text-xs font-medium text-indigo-400 cursor-not-allowed"
                title="Coming in S14"
              >
                Refresh ↺
              </button>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-gray-100 text-gray-300 text-lg font-bold">
                —
              </div>
              <p className="text-xs text-gray-400">AI scoring coming in S14</p>
            </div>
          </div>

          {/* Draft Follow-up — stub for S15 */}
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm px-5 py-4">
            <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
              AI Follow-up
            </h2>
            <button
              disabled
              className="w-full rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-400 cursor-not-allowed"
              title="Coming in S15"
            >
              ✨ Draft Follow-up Email
            </button>
            <p className="mt-1.5 text-xs text-center text-gray-400">Coming in S15</p>
          </div>

          {/* Tasks — stub for S11 */}
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm px-5 py-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Tasks</h2>
              <button
                disabled
                className="text-xs font-medium text-indigo-400 cursor-not-allowed"
                title="Coming in S11"
              >
                + Add Task
              </button>
            </div>
            <div className="flex flex-col items-center justify-center py-5 text-center">
              <p className="text-sm text-gray-400">No tasks yet</p>
              <p className="text-xs text-gray-300 mt-0.5">Coming in S11</p>
            </div>
          </div>

          {/* Metadata */}
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm px-5 py-4 space-y-3">
            <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Info</h2>
            {deal.owner && (
              <div>
                <p className="text-xs text-gray-500 mb-1">Owner</p>
                <div className="flex items-center gap-2">
                  <span className={`flex h-7 w-7 items-center justify-center rounded-full text-white text-xs font-bold flex-shrink-0 ${avatarColor(deal.owner.id)}`}>
                    {deal.owner.firstName[0]}{deal.owner.lastName[0]}
                  </span>
                  <span className="text-sm font-medium text-gray-800">
                    {deal.owner.firstName} {deal.owner.lastName}
                  </span>
                </div>
              </div>
            )}
            <ReadField label="Created"       value={formatDate(deal.createdAt)} />
            <ReadField label="Last modified"  value={formatDate(deal.updatedAt)} />
          </div>
        </div>
      </div>

      {/* Log modal */}
      {logModal && (
        <LogModal
          type={logModal}
          dealId={deal.id}
          onClose={() => setLogModal(null)}
          onLogged={() => {
            setLogModal(null)
            setActivityKey((k) => k + 1)
          }}
        />
      )}
    </div>
  )
}
