import { useEffect, useState, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import { ActivityTimeline } from '../components/common/ActivityTimeline'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ContactSummary {
  id: string
  firstName: string
  lastName: string
  jobTitle: string | null
  emails: { email: string; isPrimary: boolean }[]
}

interface DealSummary {
  id: string
  title: string
  value: number | null
  stage: string
  closedAt: string | null
}

interface AccountDetail {
  id: string
  name: string
  domain: string | null
  industry: string | null
  website: string | null
  size: string | null
  location: string | null
  description: string | null
  contacts: ContactSummary[]
  deals: DealSummary[]
  contactCount: number
  dealCount: number
  totalDealValue: number
  activityCount: number
  createdAt: string
  updatedAt: string
}

interface EditForm {
  name: string
  domain: string
  industry: string
  website: string
  size: string
  location: string
  description: string
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const SIZE_LABEL: Record<string, string> = {
  SOLO: 'Solo',
  SMALL: 'Small (2–10)',
  MEDIUM: 'Medium (11–100)',
  LARGE: 'Large (101–1 000)',
  ENTERPRISE: 'Enterprise (1 000+)',
}

const ACCOUNT_SIZES = ['SOLO', 'SMALL', 'MEDIUM', 'LARGE', 'ENTERPRISE'] as const

const STAGE_STYLES: Record<string, string> = {
  QUALIFICATION: 'bg-gray-100 text-gray-700',
  PROPOSAL:      'bg-blue-100 text-blue-700',
  NEGOTIATION:   'bg-amber-100 text-amber-700',
  CLOSED_WON:    'bg-green-100 text-green-700',
  CLOSED_LOST:   'bg-red-100 text-red-700',
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatCurrency(v: number | null): string {
  if (!v) return '—'
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`
  if (v >= 1_000) return `$${(v / 1_000).toFixed(1)}K`
  return `$${v}`
}

function getPrimaryEmail(emails: ContactSummary['emails']): string | null {
  return emails.find((e) => e.isPrimary)?.email ?? emails[0]?.email ?? null
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

const inp =
  'block w-full rounded border border-gray-300 px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500'

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-medium text-gray-500 mb-1">{label}</label>
      {children}
    </div>
  )
}

function ReadField({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <p className="text-xs text-gray-500">{label}</p>
      <p className="text-sm text-gray-800 break-words">{value ?? <span className="text-gray-300">—</span>}</p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------

type Tab = 'activity' | 'contacts' | 'deals'

export default function AccountDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()

  const [account, setAccount] = useState<AccountDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState<string | null>(null)

  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<EditForm>({
    name: '', domain: '', industry: '', website: '',
    size: '', location: '', description: '',
  })
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const [activeTab, setActiveTab] = useState<Tab>('activity')

  const fetchAccount = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setFetchError(null)
    try {
      const res = await api.get<{ data: AccountDetail; error: string | null }>(`/accounts/${id}`)
      if (res.data.error || !res.data.data) {
        setFetchError(res.data.error ?? 'Not found')
        return
      }
      const a = res.data.data
      setAccount(a)
      setForm({
        name: a.name,
        domain: a.domain ?? '',
        industry: a.industry ?? '',
        website: a.website ?? '',
        size: a.size ?? '',
        location: a.location ?? '',
        description: a.description ?? '',
      })
    } catch {
      setFetchError('Failed to load account')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => { fetchAccount() }, [fetchAccount])

  async function handleSave() {
    if (!account) return
    setSaving(true)
    setSaveError(null)
    try {
      await api.put(`/accounts/${account.id}`, {
        name: form.name.trim() || undefined,
        domain: form.domain.trim() || null,
        industry: form.industry.trim() || null,
        website: form.website.trim() || null,
        size: form.size || null,
        location: form.location.trim() || null,
        description: form.description.trim() || null,
      })
      setEditing(false)
      fetchAccount()
    } catch (e: unknown) {
      const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Failed to save'
      setSaveError(msg)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!account) return
    if (!confirm(`Delete account "${account.name}"? This cannot be undone.`)) return
    try {
      await api.delete(`/accounts/${account.id}`)
      navigate('/accounts')
    } catch {
      alert('Failed to delete account')
    }
  }

  // ── Loading / error states ──────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-indigo-200 border-t-indigo-600" />
      </div>
    )
  }

  if (fetchError || !account) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-gray-500">
        <p className="text-sm font-medium">{fetchError ?? 'Account not found'}</p>
        <button onClick={() => navigate('/accounts')} className="mt-3 text-sm text-indigo-600 hover:underline">
          Back to Accounts
        </button>
      </div>
    )
  }

  // ── Render ──────────────────────────────────────────────────────────────

  return (
    <div className="px-6 py-6 max-w-6xl">
      {/* Breadcrumb */}
      <nav className="mb-4 flex items-center gap-1.5 text-sm text-gray-500">
        <button onClick={() => navigate('/accounts')} className="hover:text-gray-800">Accounts</button>
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
        </svg>
        <span className="text-gray-900 font-medium">{account.name}</span>
      </nav>

      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div className="flex items-center gap-4">
          {/* Company initial avatar */}
          <div className="w-14 h-14 rounded-xl bg-indigo-100 flex items-center justify-center text-indigo-700 text-2xl font-bold flex-shrink-0">
            {account.name[0]?.toUpperCase() ?? '?'}
          </div>
          <div>
            <h1 className="text-xl font-semibold text-gray-900">{account.name}</h1>
            <p className="text-sm text-gray-500 mt-0.5">
              {[account.industry, account.size ? SIZE_LABEL[account.size] : null, account.location]
                .filter(Boolean)
                .join(' · ') || account.domain || '—'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {!editing && (
            <button
              onClick={() => setEditing(true)}
              className="px-3 py-1.5 text-sm font-medium rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
            >
              Edit
            </button>
          )}
          <button
            onClick={handleDelete}
            className="px-3 py-1.5 text-sm font-medium rounded-lg border border-red-200 bg-white text-red-600 hover:bg-red-50"
          >
            Delete
          </button>
        </div>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-4 gap-4 mb-6">
        {[
          { label: 'Contacts', value: account.contactCount },
          { label: 'Deals', value: account.dealCount },
          { label: 'Deal Value', value: formatCurrency(account.totalDealValue) },
          { label: 'Activities', value: account.activityCount },
        ].map(({ label, value }) => (
          <div key={label} className="rounded-lg border border-gray-200 bg-white px-4 py-3">
            <p className="text-xs text-gray-500">{label}</p>
            <p className="text-lg font-semibold text-gray-900 mt-0.5">{value}</p>
          </div>
        ))}
      </div>

      {/* Two-column layout */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">

        {/* ── Left panel: company info ───────────────────────────────────── */}
        <div className="lg:col-span-2">
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3">
              <h2 className="text-sm font-semibold text-gray-700">Company Info</h2>
              {editing ? (
                <div className="flex items-center gap-2">
                  {saveError && <span className="text-xs text-red-600">{saveError}</span>}
                  <button
                    onClick={() => { setEditing(false); setSaveError(null) }}
                    className="rounded px-2 py-1 text-xs text-gray-600 hover:bg-gray-100"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSave}
                    disabled={saving}
                    className="rounded bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {saving ? 'Saving…' : 'Save'}
                  </button>
                </div>
              ) : null}
            </div>

            {editing ? (
              <div className="px-5 py-4 space-y-3">
                <Field label="Company Name *">
                  <input className={inp} value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Domain">
                    <input className={inp} placeholder="acme.com" value={form.domain}
                      onChange={(e) => setForm((f) => ({ ...f, domain: e.target.value }))} />
                  </Field>
                  <Field label="Industry">
                    <input className={inp} value={form.industry}
                      onChange={(e) => setForm((f) => ({ ...f, industry: e.target.value }))} />
                  </Field>
                </div>
                <Field label="Website">
                  <input type="url" className={inp} placeholder="https://…" value={form.website}
                    onChange={(e) => setForm((f) => ({ ...f, website: e.target.value }))} />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Size">
                    <select className={inp} value={form.size}
                      onChange={(e) => setForm((f) => ({ ...f, size: e.target.value }))}>
                      <option value="">— Select —</option>
                      {ACCOUNT_SIZES.map((s) => (
                        <option key={s} value={s}>{SIZE_LABEL[s]}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Location">
                    <input className={inp} value={form.location}
                      onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))} />
                  </Field>
                </div>
                <Field label="Description">
                  <textarea rows={3} className={`${inp} resize-none`} value={form.description}
                    onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
                </Field>
              </div>
            ) : (
              <div className="px-5 py-4 space-y-3">
                <ReadField label="Domain" value={account.domain} />
                <ReadField label="Industry" value={account.industry} />
                <ReadField label="Website" value={account.website} />
                <ReadField label="Size" value={account.size ? SIZE_LABEL[account.size] ?? account.size : null} />
                <ReadField label="Location" value={account.location} />
                {account.description && (
                  <ReadField label="Description" value={account.description} />
                )}
                <div className="border-t border-gray-100 pt-3 space-y-2">
                  <ReadField label="Created" value={new Date(account.createdAt).toLocaleDateString()} />
                  <ReadField label="Updated" value={new Date(account.updatedAt).toLocaleDateString()} />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ── Right panel: tabs ─────────────────────────────────────────── */}
        <div className="lg:col-span-3">
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden">
            {/* Tab bar */}
            <div className="flex border-b border-gray-100">
              {(['activity', 'contacts', 'deals'] as Tab[]).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={[
                    'px-5 py-3 text-sm font-medium capitalize transition-colors',
                    activeTab === tab
                      ? 'border-b-2 border-indigo-600 text-indigo-700 -mb-px'
                      : 'text-gray-500 hover:text-gray-700',
                  ].join(' ')}
                >
                  {tab === 'activity' ? 'Activity' : tab === 'contacts' ? `Contacts (${account.contactCount})` : `Deals (${account.dealCount})`}
                </button>
              ))}
            </div>

            <div className="px-5 py-5">
              {/* Activity tab */}
              {activeTab === 'activity' && (
                <ActivityTimeline relatedId={account.id} relatedType="ACCOUNT" />
              )}

              {/* Contacts tab */}
              {activeTab === 'contacts' && (
                <div>
                  {account.contacts.length === 0 ? (
                    <div className="text-center py-10">
                      <p className="text-sm text-gray-400">No contacts linked to this account</p>
                    </div>
                  ) : (
                    <ul className="space-y-2">
                      {account.contacts.map((c) => {
                        const email = getPrimaryEmail(c.emails)
                        return (
                          <li
                            key={c.id}
                            onClick={() => navigate(`/contacts/${c.id}`)}
                            className="flex items-center justify-between rounded-lg border border-gray-100 px-4 py-3 hover:bg-gray-50 cursor-pointer"
                          >
                            <div>
                              <p className="text-sm font-medium text-gray-900">
                                {c.firstName} {c.lastName}
                              </p>
                              {c.jobTitle && (
                                <p className="text-xs text-gray-500 mt-0.5">{c.jobTitle}</p>
                              )}
                            </div>
                            {email && (
                              <p className="text-xs text-gray-400">{email}</p>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              )}

              {/* Deals tab */}
              {activeTab === 'deals' && (
                <div>
                  {account.deals.length === 0 ? (
                    <div className="text-center py-10">
                      <p className="text-sm text-gray-400">No deals linked to this account</p>
                    </div>
                  ) : (
                    <ul className="space-y-2">
                      {account.deals.map((deal) => (
                        <li
                          key={deal.id}
                          className="flex items-center justify-between rounded-lg border border-gray-100 px-4 py-3 hover:bg-gray-50"
                        >
                          <div>
                            <p className="text-sm font-medium text-gray-900">{deal.title}</p>
                            <span className={`mt-1 inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${STAGE_STYLES[deal.stage] ?? 'bg-gray-100 text-gray-600'}`}>
                              {deal.stage.replace(/_/g, ' ')}
                            </span>
                          </div>
                          <div className="text-right">
                            <p className="text-sm font-semibold text-gray-700">
                              {formatCurrency(deal.value)}
                            </p>
                            {deal.closedAt && (
                              <p className="text-xs text-gray-400 mt-0.5">
                                Closed {new Date(deal.closedAt).toLocaleDateString()}
                              </p>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

      </div>
    </div>
  )
}
