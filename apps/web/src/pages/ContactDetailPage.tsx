import { useEffect, useState, useCallback } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import { ActivityTimeline } from '../components/common/ActivityTimeline'
import { LogActivityModal, LOG_TYPES, LOG_META, type LogType } from '../components/common/LogActivityModal'
import { TaskPanel } from '../components/common/TaskPanel'
import { DraftFollowupModal } from '../components/common/DraftFollowupModal'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ContactEmail {
  id: string
  email: string
  isPrimary: boolean
}

interface Deal {
  id: string
  title: string
  value: number | null
  stage: string
  closedAt: string | null
}

interface ContactDetail {
  id: string
  firstName: string
  lastName: string
  phone: string | null
  jobTitle: string | null
  preferredChannel: string | null
  timezone: string | null
  optOut: boolean
  tags: string[]
  account: { id: string; name: string } | null
  emails: ContactEmail[]
  deals: Deal[]
  activityCount: number
  dealCount: number
  totalDealValue: number
  createdAt: string
  updatedAt: string
}

interface EditForm {
  firstName: string
  lastName: string
  email: string
  phone: string
  jobTitle: string
  preferredChannel: string
  timezone: string
  optOut: boolean
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getPrimaryEmail(emails: ContactEmail[]): string {
  return emails.find((e) => e.isPrimary)?.email ?? emails[0]?.email ?? '—'
}

function avatarColor(id: string): string {
  const COLORS = [
    'bg-blue-500', 'bg-indigo-500', 'bg-violet-500', 'bg-purple-500',
    'bg-pink-500', 'bg-rose-500', 'bg-orange-500', 'bg-teal-500',
  ]
  let hash = 0
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0
  return COLORS[Math.abs(hash) % COLORS.length]
}

function formatCurrency(v: number | null): string {
  if (v === null || v === 0) return '$0'
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`
  if (v >= 1_000) return `$${(v / 1_000).toFixed(1)}K`
  return `$${v}`
}

const STAGE_STYLES: Record<string, string> = {
  QUALIFICATION: 'bg-gray-100 text-gray-700',
  PROPOSAL:      'bg-blue-100 text-blue-700',
  NEGOTIATION:   'bg-amber-100 text-amber-700',
  CLOSED_WON:    'bg-green-100 text-green-700',
  CLOSED_LOST:   'bg-red-100 text-red-700',
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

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
      <p className="text-sm text-gray-800">{value ?? <span className="text-gray-300">—</span>}</p>
    </div>
  )
}

const inp =
  'block w-full rounded border border-gray-300 px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500'

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------

type Tab = 'activity' | 'deals' | 'notes' | 'tasks'

export default function ContactDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()

  const [contact, setContact] = useState<ContactDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState<string | null>(null)

  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<EditForm>({
    firstName: '', lastName: '', email: '', phone: '',
    jobTitle: '', preferredChannel: '', timezone: '', optOut: false,
  })
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const [activeTab, setActiveTab] = useState<Tab>('activity')
  const [noteText, setNoteText] = useState('')
  const [savingNote, setSavingNote] = useState(false)
  const [logModal, setLogModal] = useState<LogType | null>(null)
  const [activityKey, setActivityKey] = useState(0)
  const [showDraftModal, setShowDraftModal] = useState(false)

  // tag management
  const [newTag, setNewTag] = useState('')
  const [tagSaving, setTagSaving] = useState(false)

  const fetchContact = useCallback(async () => {
    if (!id) return
    setLoading(true)
    setFetchError(null)
    try {
      const res = await api.get<{ data: ContactDetail; error: string | null }>(`/contacts/${id}`)
      if (res.data.error || !res.data.data) {
        setFetchError(res.data.error ?? 'Not found')
        return
      }
      const c = res.data.data
      setContact(c)
      setForm({
        firstName: c.firstName,
        lastName: c.lastName,
        email: getPrimaryEmail(c.emails) === '—' ? '' : getPrimaryEmail(c.emails),
        phone: c.phone ?? '',
        jobTitle: c.jobTitle ?? '',
        preferredChannel: c.preferredChannel ?? '',
        timezone: c.timezone ?? '',
        optOut: c.optOut,
      })
    } catch {
      setFetchError('Failed to load contact')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => { fetchContact() }, [fetchContact])

  async function handleSave() {
    if (!contact) return
    setSaving(true)
    setSaveError(null)
    try {
      await api.put(`/contacts/${contact.id}`, {
        firstName: form.firstName.trim() || undefined,
        lastName: form.lastName.trim() || undefined,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        jobTitle: form.jobTitle.trim() || null,
        preferredChannel: form.preferredChannel.trim() || null,
        timezone: form.timezone.trim() || null,
        optOut: form.optOut,
      })
      setEditing(false)
      fetchContact()
    } catch (e: unknown) {
      const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error ?? 'Failed to save'
      setSaveError(msg)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!contact) return
    if (!confirm(`Delete ${contact.firstName} ${contact.lastName}? This cannot be undone.`)) return
    try {
      await api.delete(`/contacts/${contact.id}`)
      navigate('/contacts')
    } catch {
      alert('Failed to delete contact')
    }
  }

  async function handleAddTag(e: React.FormEvent) {
    e.preventDefault()
    const tag = newTag.trim()
    if (!tag || !contact) return
    setTagSaving(true)
    try {
      await api.post(`/contacts/${contact.id}/tags`, { tags: [tag] })
      setNewTag('')
      fetchContact()
    } catch {
      // ignore
    } finally {
      setTagSaving(false)
    }
  }

  async function handleRemoveTag(tag: string) {
    if (!contact) return
    try {
      await api.delete(`/contacts/${contact.id}/tags`, { data: { tags: [tag] } })
      fetchContact()
    } catch {
      // ignore
    }
  }

  async function handleSaveNote(e: React.FormEvent) {
    e.preventDefault()
    const text = noteText.trim()
    if (!text || !contact) return
    setSavingNote(true)
    try {
      await api.post('/activities', {
        type: 'NOTE',
        body: text,
        relatedId: contact.id,
        relatedType: 'CONTACT',
      })
      setNoteText('')
      // Re-mount timeline by re-fetching contact (activityCount will bump)
      fetchContact()
    } catch {
      // ignore
    } finally {
      setSavingNote(false)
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

  if (fetchError || !contact) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-gray-500">
        <p className="text-sm font-medium">{fetchError ?? 'Contact not found'}</p>
        <button onClick={() => navigate('/contacts')} className="mt-3 text-sm text-indigo-600 hover:underline">
          Back to Contacts
        </button>
      </div>
    )
  }

  const primaryEmail = getPrimaryEmail(contact.emails)
  const initials = `${contact.firstName[0] ?? ''}${contact.lastName[0] ?? ''}`.toUpperCase()

  // ── Render ──────────────────────────────────────────────────────────────

  return (
    <div className="px-6 py-6 max-w-6xl">
      {/* Breadcrumb */}
      <nav className="mb-4 flex items-center gap-1.5 text-sm text-gray-500">
        <button onClick={() => navigate('/contacts')} className="hover:text-gray-800">Contacts</button>
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
        </svg>
        <span className="text-gray-900 font-medium">{contact.firstName} {contact.lastName}</span>
      </nav>

      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div className="flex items-center gap-4">
          <div className={`w-14 h-14 rounded-full flex items-center justify-center text-white text-xl font-semibold flex-shrink-0 ${avatarColor(contact.id)}`}>
            {initials}
          </div>
          <div>
            <h1 className="text-xl font-semibold text-gray-900">{contact.firstName} {contact.lastName}</h1>
            <p className="text-sm text-gray-500 mt-0.5">
              {[contact.jobTitle, contact.account?.name].filter(Boolean).join(' · ') || primaryEmail}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowDraftModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg border border-indigo-300 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition-colors"
          >
            ✨ Draft Follow-up
          </button>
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
      <div className="grid grid-cols-3 gap-4 mb-6">
        {[
          { label: 'Activities', value: contact.activityCount },
          { label: 'Deals', value: contact.dealCount },
          { label: 'Deal Value', value: formatCurrency(contact.totalDealValue) },
        ].map(({ label, value }) => (
          <div key={label} className="rounded-lg border border-gray-200 bg-white px-4 py-3">
            <p className="text-xs text-gray-500">{label}</p>
            <p className="text-lg font-semibold text-gray-900 mt-0.5">{value}</p>
          </div>
        ))}
      </div>

      {/* Two-column layout */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">

        {/* ── Left panel: profile form ───────────────────────────────────── */}
        <div className="lg:col-span-2 space-y-5">
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3">
              <h2 className="text-sm font-semibold text-gray-700">Profile</h2>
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
                <div className="grid grid-cols-2 gap-3">
                  <Field label="First Name">
                    <input className={inp} value={form.firstName}
                      onChange={(e) => setForm((f) => ({ ...f, firstName: e.target.value }))} />
                  </Field>
                  <Field label="Last Name">
                    <input className={inp} value={form.lastName}
                      onChange={(e) => setForm((f) => ({ ...f, lastName: e.target.value }))} />
                  </Field>
                </div>
                <Field label="Email">
                  <input type="email" className={inp} value={form.email}
                    onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
                </Field>
                <Field label="Phone">
                  <input type="tel" className={inp} value={form.phone}
                    onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
                </Field>
                <Field label="Job Title">
                  <input className={inp} value={form.jobTitle}
                    onChange={(e) => setForm((f) => ({ ...f, jobTitle: e.target.value }))} />
                </Field>
                <Field label="Preferred Channel">
                  <input className={inp} value={form.preferredChannel}
                    onChange={(e) => setForm((f) => ({ ...f, preferredChannel: e.target.value }))} />
                </Field>
                <Field label="Timezone">
                  <input className={inp} value={form.timezone}
                    onChange={(e) => setForm((f) => ({ ...f, timezone: e.target.value }))} />
                </Field>
                <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.optOut}
                    onChange={(e) => setForm((f) => ({ ...f, optOut: e.target.checked }))}
                    className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  Opted out of communications
                </label>
              </div>
            ) : (
              <div className="px-5 py-4 space-y-3">
                <ReadField label="Email" value={primaryEmail === '—' ? null : primaryEmail} />
                <ReadField label="Phone" value={contact.phone} />
                <ReadField label="Job Title" value={contact.jobTitle} />
                <ReadField label="Company" value={contact.account?.name} />
                <ReadField label="Preferred Channel" value={contact.preferredChannel} />
                <ReadField label="Timezone" value={contact.timezone} />
                <div>
                  <p className="text-xs text-gray-500">Opt-out</p>
                  <p className="text-sm text-gray-800">{contact.optOut ? 'Yes' : 'No'}</p>
                </div>
                <div>
                  <p className="text-xs text-gray-500">Created</p>
                  <p className="text-sm text-gray-800">{new Date(contact.createdAt).toLocaleDateString()}</p>
                </div>
              </div>
            )}
          </div>

          {/* Tags card */}
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm px-5 py-4">
            <h2 className="text-sm font-semibold text-gray-700 mb-3">Tags</h2>
            <div className="flex flex-wrap gap-1.5 mb-3">
              {contact.tags.length === 0 && (
                <p className="text-xs text-gray-400">No tags yet</p>
              )}
              {contact.tags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 rounded-full bg-indigo-50 text-indigo-700 px-2.5 py-0.5 text-xs font-medium"
                >
                  {tag}
                  <button
                    onClick={() => handleRemoveTag(tag)}
                    className="text-indigo-400 hover:text-indigo-700 ml-0.5"
                    aria-label={`Remove tag ${tag}`}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <form onSubmit={handleAddTag} className="flex gap-2">
              <input
                className="flex-1 rounded border border-gray-300 px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
                placeholder="Add tag…"
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
              />
              <button
                type="submit"
                disabled={!newTag.trim() || tagSaving}
                className="px-2.5 py-1 text-xs font-medium rounded bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40"
              >
                Add
              </button>
            </form>
          </div>
        </div>

        {/* ── Right panel: tabs ─────────────────────────────────────────── */}
        <div className="lg:col-span-3">
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden">
            {/* Tab bar */}
            <div className="flex border-b border-gray-100 flex-wrap">
              {(['activity', 'tasks', 'deals', 'notes'] as Tab[]).map((tab) => (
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
                  {tab === 'activity' ? 'Activity' : tab === 'tasks' ? 'Tasks' : tab === 'deals' ? 'Deals' : 'Notes'}
                </button>
              ))}
            </div>

            <div className="px-5 py-5">
              {/* Activity Timeline tab */}
              {activeTab === 'activity' && (
                <div className="space-y-4">
                  {/* Log activity quick buttons */}
                  <div className="flex flex-wrap gap-2">
                    {(LOG_TYPES as readonly LogType[]).map((type) => {
                      const meta = LOG_META[type]
                      return (
                        <button
                          key={type}
                          onClick={() => setLogModal(type)}
                          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 transition-colors"
                        >
                          <span>{meta.icon}</span>
                          Log {meta.label}
                        </button>
                      )
                    })}
                  </div>
                  <ActivityTimeline key={activityKey} relatedId={contact.id} relatedType="CONTACT" />
                </div>
              )}

              {/* Linked Deals tab */}
              {activeTab === 'deals' && (
                <div>
                  {contact.deals.length === 0 ? (
                    <div className="text-center py-10">
                      <p className="text-sm text-gray-400">No deals linked to this contact</p>
                    </div>
                  ) : (
                    <ul className="space-y-2">
                      {contact.deals.map((deal) => (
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
                          <p className="text-sm font-semibold text-gray-700">
                            {formatCurrency(deal.value)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* Tasks tab */}
              {activeTab === 'tasks' && (
                <TaskPanel relatedId={contact.id} relatedType="CONTACT" />
              )}

              {/* Notes tab */}
              {activeTab === 'notes' && (
                <div className="space-y-4">
                  <form onSubmit={handleSaveNote} className="space-y-2">
                    <textarea
                      rows={3}
                      className="block w-full rounded border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500 resize-none"
                      placeholder="Add a note…"
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={!noteText.trim() || savingNote}
                        className="px-4 py-1.5 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        {savingNote ? 'Saving…' : 'Save Note'}
                      </button>
                    </div>
                  </form>

                  {/* Notes shown via activity timeline filtered to NOTE type — just use ActivityTimeline */}
                  <ActivityTimeline relatedId={contact.id} relatedType="CONTACT" />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Log Activity Modal */}
      {logModal && (
        <LogActivityModal
          type={logModal}
          relatedId={contact.id}
          relatedType="CONTACT"
          onClose={() => setLogModal(null)}
          onLogged={() => {
            setLogModal(null)
            setActivityKey((k) => k + 1)
          }}
        />
      )}

      {showDraftModal && (
        <DraftFollowupModal
          relatedId={contact.id}
          relatedType="CONTACT"
          onClose={() => setShowDraftModal(false)}
        />
      )}
    </div>
  )
}
