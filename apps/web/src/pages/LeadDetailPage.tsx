import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { DraftFollowupModal } from '../components/common/DraftFollowupModal'

// ---------- Types ----------

interface ScoreBreakdown {
  profile:    number
  engagement: number
  recency:    number
  pipeline:   number
  total:      number
}

interface Activity {
  id: string
  type: string
  direction?: string | null
  body?: string | null
  createdAt: string
  user?: { id: string; firstName: string; lastName: string } | null
}

interface LeadDetail {
  id: string
  firstName: string
  lastName: string
  email: string
  phone?: string | null
  company?: string | null
  jobTitle?: string | null
  source?: string | null
  status: string
  score: number
  temperature: 'HOT' | 'WARM' | 'COLD'
  customFields?: Record<string, unknown> | null
  assignedToId?: string | null
  assignedTo?: { id: string; firstName: string; lastName: string } | null
  contact?: { id: string; firstName: string; lastName: string } | null
  account?: { id: string; name: string } | null
  activities: Activity[]
  createdAt: string
  updatedAt: string
}

interface EditForm {
  firstName: string
  lastName: string
  email: string
  phone: string
  company: string
  jobTitle: string
  status: string
  score: number | ''
}

// ---------- Constants ----------

const STATUSES = ['NEW', 'CONTACTED', 'QUALIFIED', 'UNQUALIFIED', 'CONVERTED']

const STATUS_STYLES: Record<string, string> = {
  NEW: 'bg-gray-100 text-gray-700',
  CONTACTED: 'bg-blue-100 text-blue-700',
  QUALIFIED: 'bg-green-100 text-green-700',
  UNQUALIFIED: 'bg-red-100 text-red-700',
  CONVERTED: 'bg-purple-100 text-purple-700',
}

const TEMP_STYLES: Record<string, string> = {
  HOT: 'bg-red-100 text-red-700',
  WARM: 'bg-amber-100 text-amber-700',
  COLD: 'bg-blue-100 text-blue-700',
}
const TEMP_EMOJI: Record<string, string> = { HOT: '🔥', WARM: '☀️', COLD: '❄️' }

const ACTIVITY_TYPE_LABEL: Record<string, string> = {
  NOTE: 'Note',
  CALL: 'Call',
  EMAIL: 'Email',
  MEETING: 'Meeting',
  STATUS_CHANGE: 'Status change',
  SCORE_CHANGE: 'Score change',
  AI_DRAFT: 'AI draft',
}

// ---------- Component ----------

export default function LeadDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { user } = useAuth()

  const [lead, setLead] = useState<LeadDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [breakdown, setBreakdown] = useState<ScoreBreakdown | null>(null)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<EditForm>({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    company: '',
    jobTitle: '',
    status: '',
    score: '',
  })
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [showDraftModal, setShowDraftModal] = useState(false)

  async function fetchLead() {
    setLoading(true)
    setFetchError(null)
    try {
      const res = await api.get<{ data: { lead: LeadDetail } | null; error: string | null }>(`/leads/${id}`)
      if (res.data.error || !res.data.data) {
        setFetchError(res.data.error ?? 'Not found')
      } else {
        const l = res.data.data.lead
        setLead(l)
        setForm({
          firstName: l.firstName,
          lastName: l.lastName,
          email: l.email,
          phone: l.phone ?? '',
          company: l.company ?? '',
          jobTitle: l.jobTitle ?? '',
          status: l.status,
          score: l.score,
        })
      }
    } catch {
      setFetchError('Failed to load lead')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (id) fetchLead()
  }, [id])

  // Silently refresh score + breakdown every 30 s to pick up async recalculations
  useEffect(() => {
    if (!id) return

    async function refreshScore() {
      try {
        const [leadRes, bdRes] = await Promise.all([
          api.get<{ data: (LeadDetail & { temperature: string }) | null; error: string | null }>(`/leads/${id}`),
          api.get<{ data: ScoreBreakdown | null; error: string | null }>(`/leads/${id}/score-breakdown`),
        ])
        // API returns lead directly in data (flat, not nested)
        if (leadRes.data.data) {
          const l = leadRes.data.data
          setLead((prev) => prev ? { ...prev, score: l.score, temperature: l.temperature as LeadDetail['temperature'] } : prev)
        }
        if (bdRes.data.data) setBreakdown(bdRes.data.data)
      } catch { /* ignore — background poll */ }
    }

    refreshScore() // fetch breakdown immediately on mount
    pollRef.current = setInterval(refreshScore, 30_000)
    return () => {
      if (pollRef.current) clearInterval(pollRef.current)
    }
  }, [id])

  async function handleSave() {
    if (!lead) return
    setSaving(true)
    setSaveError(null)
    try {
      const body: Record<string, unknown> = {
        firstName: form.firstName.trim() || undefined,
        lastName: form.lastName.trim() || undefined,
        email: form.email.trim() || undefined,
        phone: form.phone.trim() || undefined,
        company: form.company.trim() || undefined,
        jobTitle: form.jobTitle.trim() || undefined,
        status: form.status || undefined,
        score: form.score !== '' ? Number(form.score) : undefined,
      }
      await api.put(`/leads/${lead.id}`, body)
      setEditing(false)
      fetchLead()
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Failed to save'
      setSaveError(msg)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!lead) return
    if (!confirm(`Delete lead ${lead.firstName} ${lead.lastName}? This cannot be undone.`)) return
    try {
      await api.delete(`/leads/${lead.id}`)
      navigate('/leads')
    } catch {
      alert('Failed to delete lead')
    }
  }

  const canEdit =
    user?.role === 'ADMIN' ||
    user?.role === 'MANAGER' ||
    (user?.role === 'REP' && lead?.assignedToId === user?.id)

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-200 border-t-blue-600" />
      </div>
    )
  }

  if (fetchError || !lead) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-gray-500">
        <p className="text-sm font-medium">{fetchError ?? 'Lead not found'}</p>
        <button onClick={() => navigate('/leads')} className="mt-3 text-sm text-blue-600 hover:underline">
          Back to Leads
        </button>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-6">
      {/* Breadcrumb */}
      <nav className="mb-4 flex items-center gap-1.5 text-sm text-gray-500">
        <button onClick={() => navigate('/leads')} className="hover:text-gray-800">Leads</button>
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
        </svg>
        <span className="text-gray-900 font-medium">{lead.firstName} {lead.lastName}</span>
      </nav>

      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-100 text-blue-700 font-semibold text-lg">
            {lead.firstName[0]}{lead.lastName[0]}
          </div>
          <div>
            <h1 className="text-xl font-semibold text-gray-900">{lead.firstName} {lead.lastName}</h1>
            {lead.jobTitle && lead.company && (
              <p className="text-sm text-gray-500">{lead.jobTitle} at {lead.company}</p>
            )}
            {lead.jobTitle && !lead.company && <p className="text-sm text-gray-500">{lead.jobTitle}</p>}
            {!lead.jobTitle && lead.company && <p className="text-sm text-gray-500">{lead.company}</p>}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowDraftModal(true)}
            className="flex items-center gap-1.5 rounded-md border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-sm font-medium text-indigo-700 hover:bg-indigo-100 transition-colors"
          >
            ✨ Draft Follow-up
          </button>
          {canEdit && !editing && (
            <button
              onClick={() => setEditing(true)}
              className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              Edit
            </button>
          )}
          {canEdit && (
            <button
              onClick={handleDelete}
              className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50"
            >
              Delete
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Left: Details */}
        <div className="lg:col-span-2 space-y-5">
          {/* Info Card */}
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3">
              <h2 className="text-sm font-semibold text-gray-700">Lead Details</h2>
              {editing && (
                <div className="flex items-center gap-2">
                  {saveError && <span className="text-xs text-red-600">{saveError}</span>}
                  <button
                    onClick={() => { setEditing(false); setSaveError(null) }}
                    className="rounded px-3 py-1 text-xs font-medium text-gray-600 hover:bg-gray-100"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSave}
                    disabled={saving}
                    className="rounded bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {saving ? 'Saving…' : 'Save'}
                  </button>
                </div>
              )}
            </div>
            <div className="px-5 py-4 grid grid-cols-2 gap-x-6 gap-y-4">
              {editing ? (
                <>
                  <Field label="First Name">
                    <input
                      value={form.firstName}
                      onChange={(e) => setForm((f) => ({ ...f, firstName: e.target.value }))}
                      className="block w-full rounded border border-gray-300 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </Field>
                  <Field label="Last Name">
                    <input
                      value={form.lastName}
                      onChange={(e) => setForm((f) => ({ ...f, lastName: e.target.value }))}
                      className="block w-full rounded border border-gray-300 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </Field>
                  <Field label="Email">
                    <input
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                      className="block w-full rounded border border-gray-300 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </Field>
                  <Field label="Phone">
                    <input
                      type="tel"
                      value={form.phone}
                      onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                      className="block w-full rounded border border-gray-300 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </Field>
                  <Field label="Company">
                    <input
                      value={form.company}
                      onChange={(e) => setForm((f) => ({ ...f, company: e.target.value }))}
                      className="block w-full rounded border border-gray-300 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </Field>
                  <Field label="Job Title">
                    <input
                      value={form.jobTitle}
                      onChange={(e) => setForm((f) => ({ ...f, jobTitle: e.target.value }))}
                      className="block w-full rounded border border-gray-300 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </Field>
                  <Field label="Status">
                    <select
                      value={form.status}
                      onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                      className="block w-full rounded border border-gray-300 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
                    >
                      {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </Field>
                  <Field label="Score (0–100)">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={form.score}
                      onChange={(e) => setForm((f) => ({ ...f, score: e.target.value === '' ? '' : Number(e.target.value) }))}
                      className="block w-full rounded border border-gray-300 px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </Field>
                </>
              ) : (
                <>
                  <ReadField label="Email" value={lead.email} />
                  <ReadField label="Phone" value={lead.phone} />
                  <ReadField label="Company" value={lead.company} />
                  <ReadField label="Job Title" value={lead.jobTitle} />
                  <ReadField label="Source" value={lead.source?.replace(/_/g, ' ')} />
                  <div>
                    <p className="text-xs text-gray-500 mb-1">Status</p>
                    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[lead.status] ?? 'bg-gray-100 text-gray-600'}`}>
                      {lead.status}
                    </span>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 mb-1">Score</p>
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${TEMP_STYLES[lead.temperature] ?? 'bg-gray-100 text-gray-600'}`}>
                      {TEMP_EMOJI[lead.temperature]}{lead.score}
                    </span>
                  </div>
                  <ReadField label="Assigned To"
                    value={lead.assignedTo ? `${lead.assignedTo.firstName} ${lead.assignedTo.lastName}` : null}
                  />
                </>
              )}
            </div>
          </div>

          {/* Activities */}
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
            <div className="border-b border-gray-100 px-5 py-3">
              <h2 className="text-sm font-semibold text-gray-700">Recent Activity</h2>
            </div>
            {lead.activities.length === 0 ? (
              <div className="px-5 py-6 text-sm text-gray-400 text-center">No activity yet</div>
            ) : (
              <ul className="divide-y divide-gray-50">
                {lead.activities.map((act) => (
                  <li key={act.id} className="px-5 py-3 flex items-start gap-3">
                    <div className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-gray-100 text-xs text-gray-500 font-medium">
                      {act.type[0]}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-gray-700">{ACTIVITY_TYPE_LABEL[act.type] ?? act.type}</span>
                        <span className="text-xs text-gray-400 whitespace-nowrap">
                          {new Date(act.createdAt).toLocaleString()}
                        </span>
                      </div>
                      {act.body && <p className="mt-0.5 text-sm text-gray-600 line-clamp-2">{act.body}</p>}
                      {act.user && (
                        <p className="mt-0.5 text-xs text-gray-400">{act.user.firstName} {act.user.lastName}</p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Right: Sidebar */}
        <div className="space-y-4">
          {/* Meta */}
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm px-5 py-4 space-y-3">
            <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Info</h2>
            <ReadField label="Created" value={new Date(lead.createdAt).toLocaleDateString()} />
            <ReadField label="Updated" value={new Date(lead.updatedAt).toLocaleDateString()} />
            {lead.contact && (
              <ReadField label="Contact" value={`${lead.contact.firstName} ${lead.contact.lastName}`} />
            )}
            {lead.account && (
              <ReadField label="Account" value={lead.account.name} />
            )}
          </div>

          {/* Score Breakdown */}
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm px-5 py-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Score Breakdown</h2>
              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${TEMP_STYLES[lead.temperature] ?? 'bg-gray-100 text-gray-600'}`}>
                {TEMP_EMOJI[lead.temperature]}{lead.score}
              </span>
            </div>
            {breakdown ? (
              <div className="space-y-2">
                {([
                  { label: 'Profile',    value: breakdown.profile,    max: 20 },
                  { label: 'Engagement', value: breakdown.engagement, max: 35 },
                  { label: 'Recency',    value: breakdown.recency,    max: 25 },
                  { label: 'Pipeline',   value: breakdown.pipeline,   max: 20 },
                ] as const).map(({ label, value, max }) => (
                  <div key={label}>
                    <div className="flex justify-between mb-0.5">
                      <span className="text-xs text-gray-500">{label}</span>
                      <span className="text-xs font-medium text-gray-700">{value}/{max}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-blue-500 transition-all duration-500"
                        style={{ width: `${Math.round((value / max) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-gray-400">Loading…</div>
            )}
          </div>

          {/* Custom Fields */}
          {lead.customFields && Object.keys(lead.customFields).length > 0 && (
            <div className="rounded-xl border border-gray-200 bg-white shadow-sm px-5 py-4 space-y-3">
              <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Custom Fields</h2>
              {Object.entries(lead.customFields).map(([key, val]) => (
                <ReadField key={key} label={key} value={String(val)} />
              ))}
            </div>
          )}
        </div>
      </div>

      {showDraftModal && (
        <DraftFollowupModal
          relatedId={lead.id}
          relatedType="LEAD"
          onClose={() => setShowDraftModal(false)}
        />
      )}
    </div>
  )
}

// ---------- Sub-components ----------

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs text-gray-500 mb-1">{label}</label>
      {children}
    </div>
  )
}

function ReadField({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <p className="text-xs text-gray-500">{label}</p>
      <p className="text-sm text-gray-800">{value ?? <span className="text-gray-300">—</span>}</p>
    </div>
  )
}
