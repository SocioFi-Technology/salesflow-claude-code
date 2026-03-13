import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/api'

// ── Types ──────────────────────────────────────────────────────────────────

interface FormField {
  name: string
  label: string
  type: 'text' | 'email' | 'tel'
  required: boolean
}

interface Form {
  id: string
  title: string
  fields: FormField[]
  redirectUrl: string | null
  assignToId: string | null
  isActive: boolean
  createdAt: string
}

interface FormsResponse {
  data: { forms: Form[]; total: number } | null
  error: string | null
}

// ── Embed snippet generator ────────────────────────────────────────────────

function buildSnippet(formId: string, title: string): string {
  const host = window.location.origin
  return `<!-- SalesFlow Form: ${title} -->
<div id="sf-form-${formId}"></div>
<script>
(function(w,d,host,id){
  var i=d.createElement('iframe');
  i.src=host+'/embed/'+id;
  i.id='sf-iframe-'+id;
  i.style.cssText='width:100%;border:0;min-height:320px;overflow:hidden';
  i.scrolling='no';
  i.title='Contact Form';
  d.getElementById('sf-form-'+id).appendChild(i);
  w.addEventListener('message',function(e){
    if(e.data&&e.data.type==='sf-resize'&&e.data.formId===id){
      i.style.height=e.data.height+'px';
    }
  });
})(window,document,'${host}','${formId}');
<\/script>`
}

// ── New Form Modal ─────────────────────────────────────────────────────────

interface NewFormModalProps {
  onClose: () => void
  onCreated: (form: Form) => void
}

function NewFormModal({ onClose, onCreated }: NewFormModalProps) {
  const [title, setTitle] = useState('')
  const [redirectUrl, setRedirectUrl] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim()) {
      setError('Title is required')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      const res = await api.post<{ data: Form | null; error: string | null }>('/forms', {
        title: title.trim(),
        redirectUrl: redirectUrl.trim() || undefined,
      })
      if (res.data.error || !res.data.data) {
        setError(res.data.error ?? 'Failed to create form')
      } else {
        onCreated(res.data.data)
      }
    } catch {
      setError('Network error')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4">
          <h2 className="text-base font-semibold text-gray-900">New Form</h2>
          <button
            onClick={onClose}
            className="rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="px-6 py-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              Form Title <span className="text-red-500">*</span>
            </label>
            <input
              autoFocus
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Contact Us"
              className="block w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              Redirect URL <span className="text-gray-400 font-normal">(optional)</span>
            </label>
            <input
              type="url"
              value={redirectUrl}
              onChange={(e) => setRedirectUrl(e.target.value)}
              placeholder="https://yoursite.com/thank-you"
              className="block w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <p className="mt-1 text-xs text-gray-500">
              After submission, redirect the visitor to this URL instead of showing the success message.
            </p>
          </div>

          {error && (
            <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? 'Creating…' : 'Create Form'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ── Snippet Modal ──────────────────────────────────────────────────────────

interface SnippetModalProps {
  form: Form
  onClose: () => void
}

function SnippetModal({ form, onClose }: SnippetModalProps) {
  const [copied, setCopied] = useState(false)
  const snippet = buildSnippet(form.id, form.title)

  function handleCopy() {
    navigator.clipboard.writeText(snippet).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-2xl rounded-xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-gray-900">Embed Snippet</h2>
            <p className="text-xs text-gray-500 mt-0.5">{form.title}</p>
          </div>
          <button
            onClick={onClose}
            className="rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="px-6 py-5">
          <p className="mb-3 text-sm text-gray-600">
            Paste this snippet into your website's HTML where you want the form to appear.
            The iframe will auto-resize to fit the form height.
          </p>
          <div className="relative">
            <pre className="overflow-x-auto rounded-lg bg-gray-900 p-4 text-xs text-gray-100 leading-relaxed whitespace-pre-wrap break-all">
              {snippet}
            </pre>
            <button
              onClick={handleCopy}
              className="absolute right-3 top-3 rounded-md bg-gray-700 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-gray-600 transition-colors"
            >
              {copied ? (
                <span className="flex items-center gap-1">
                  <svg className="h-3.5 w-3.5 text-green-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                  Copied!
                </span>
              ) : (
                <span className="flex items-center gap-1">
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                  Copy
                </span>
              )}
            </button>
          </div>

          <div className="mt-4 rounded-lg bg-indigo-50 border border-indigo-100 px-4 py-3">
            <p className="text-xs text-indigo-800 font-medium mb-1">Dark mode</p>
            <p className="text-xs text-indigo-700">
              Append <code className="bg-indigo-100 rounded px-1">?theme=dark</code> to the{' '}
              <code className="bg-indigo-100 rounded px-1">i.src</code> URL to use the dark colour scheme.
            </p>
          </div>
        </div>

        <div className="flex justify-end border-t border-gray-200 px-6 py-4">
          <button
            onClick={onClose}
            className="rounded-md bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Main Page ──────────────────────────────────────────────────────────────

export default function FormsPage() {
  const { user } = useAuth()
  const [forms, setForms] = useState<Form[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [showNewModal, setShowNewModal] = useState(false)
  const [snippetForm, setSnippetForm] = useState<Form | null>(null)

  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  useEffect(() => {
    setLoading(true)
    api
      .get<FormsResponse>('/forms?limit=100')
      .then((res) => {
        if (res.data.error || !res.data.data) {
          setLoadError(res.data.error ?? 'Failed to load forms')
        } else {
          setForms(res.data.data.forms)
        }
      })
      .catch(() => setLoadError('Network error'))
      .finally(() => setLoading(false))
  }, [])

  async function handleToggleActive(form: Form) {
    setTogglingId(form.id)
    try {
      const res = await api.put<{ data: Form | null; error: string | null }>(
        `/forms/${form.id}`,
        { isActive: !form.isActive },
      )
      if (res.data.data) {
        setForms((prev) => prev.map((f) => (f.id === form.id ? res.data.data! : f)))
      }
    } finally {
      setTogglingId(null)
    }
  }

  async function handleDelete(formId: string) {
    if (!window.confirm('Delete this form? This cannot be undone.')) return
    setDeletingId(formId)
    try {
      await api.delete(`/forms/${formId}`)
      setForms((prev) => prev.filter((f) => f.id !== formId))
    } finally {
      setDeletingId(null)
    }
  }

  const canManage = user?.role === 'ADMIN' || user?.role === 'MANAGER'

  return (
    <div className="flex flex-col gap-6 px-6 py-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">Web Forms</h1>
          <p className="mt-0.5 text-sm text-gray-500">
            Embed lead-capture forms on any external website.
          </p>
        </div>
        {canManage && (
          <button
            onClick={() => setShowNewModal(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 transition-colors"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            New Form
          </button>
        )}
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-indigo-200 border-t-indigo-600" />
          </div>
        ) : loadError ? (
          <div className="px-6 py-12 text-center text-sm text-red-600">{loadError}</div>
        ) : forms.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-16 text-center">
            <svg className="mb-3 h-10 w-10 text-gray-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 002.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 00-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.1-.664m-5.8 0A2.251 2.251 0 0113.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25zM6.75 12h.008v.008H6.75V12zm0 3h.008v.008H6.75V15zm0 3h.008v.008H6.75V18z" />
            </svg>
            <p className="text-sm font-medium text-gray-500">No forms yet</p>
            {canManage && (
              <p className="mt-1 text-xs text-gray-400">
                Create your first form to start capturing leads.
              </p>
            )}
          </div>
        ) : (
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
                  Title
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
                  Fields
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
                  Status
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
                  Created
                </th>
                <th className="relative px-6 py-3">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 bg-white">
              {forms.map((form) => (
                <tr key={form.id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-6 py-4">
                    <p className="text-sm font-medium text-gray-900">{form.title}</p>
                    {form.redirectUrl && (
                      <p className="mt-0.5 text-xs text-gray-400 truncate max-w-xs">
                        ↪ {form.redirectUrl}
                      </p>
                    )}
                  </td>
                  <td className="px-6 py-4 text-sm text-gray-600">
                    {form.fields.length} field{form.fields.length !== 1 ? 's' : ''}
                  </td>
                  <td className="px-6 py-4">
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        form.isActive
                          ? 'bg-green-100 text-green-700'
                          : 'bg-gray-100 text-gray-500'
                      }`}
                    >
                      {form.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-sm text-gray-500">
                    {new Date(form.createdAt).toLocaleDateString()}
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex items-center justify-end gap-2">
                      {/* Embed snippet */}
                      <button
                        onClick={() => setSnippetForm(form)}
                        title="Get embed snippet"
                        className="inline-flex items-center gap-1 rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 transition-colors"
                      >
                        <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M17.25 6.75L22.5 12l-5.25 5.25m-10.5 0L1.5 12l5.25-5.25m7.5-3l-4.5 16.5" />
                        </svg>
                        Embed
                      </button>

                      {/* Toggle active */}
                      {canManage && (
                        <button
                          onClick={() => handleToggleActive(form)}
                          disabled={togglingId === form.id}
                          title={form.isActive ? 'Deactivate' : 'Activate'}
                          className="inline-flex items-center rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition-colors"
                        >
                          {togglingId === form.id ? (
                            <svg className="h-3.5 w-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                            </svg>
                          ) : form.isActive ? (
                            'Deactivate'
                          ) : (
                            'Activate'
                          )}
                        </button>
                      )}

                      {/* Delete */}
                      {canManage && (
                        <button
                          onClick={() => handleDelete(form.id)}
                          disabled={deletingId === form.id}
                          title="Delete form"
                          className="inline-flex items-center rounded-md border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50 transition-colors"
                        >
                          {deletingId === form.id ? (
                            <svg className="h-3.5 w-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
                              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                            </svg>
                          ) : (
                            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                            </svg>
                          )}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Modals */}
      {showNewModal && (
        <NewFormModal
          onClose={() => setShowNewModal(false)}
          onCreated={(form) => {
            setForms((prev) => [form, ...prev])
            setShowNewModal(false)
          }}
        />
      )}

      {snippetForm && (
        <SnippetModal
          form={snippetForm}
          onClose={() => setSnippetForm(null)}
        />
      )}
    </div>
  )
}
