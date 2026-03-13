import { useState, useEffect } from 'react'
import { api } from '../../lib/api'

interface Contact {
  id: string
  firstName: string
  lastName: string
}

interface Props {
  stageId:   string
  stageName: string
  onClose:   () => void
  onCreated: () => void
}

const inputCls =
  'block w-full rounded border border-gray-300 px-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500'

export function QuickAddDealModal({ stageId, stageName, onClose, onCreated }: Props) {
  const [form, setForm]       = useState({ title: '', value: '', contactId: '' })
  const [contacts, setContacts] = useState<Contact[]>([])
  const [saving, setSaving]   = useState(false)
  const [err, setErr]         = useState<string | null>(null)

  function set(field: keyof typeof form, val: string) {
    setForm((f) => ({ ...f, [field]: val }))
  }

  useEffect(() => {
    api
      .get<{ data: { contacts: Contact[] } }>('/contacts?limit=100&sort=firstName&order=asc')
      .then((r) => setContacts(r.data.data.contacts))
      .catch(() => {/* non-fatal */})
  }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.title.trim()) { setErr('Deal title is required'); return }
    if (!form.contactId)    { setErr('Contact is required'); return }
    setSaving(true)
    setErr(null)
    try {
      await api.post('/deals', {
        title:     form.title.trim(),
        value:     form.value ? parseFloat(form.value) : 0,
        contactId: form.contactId,
        stageId,
      })
      onCreated()
    } catch (e: unknown) {
      const msg = (e as { response?: { data?: { error?: string } } }).response?.data?.error
      setErr(msg ?? 'Failed to create deal')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-sm">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h2 className="text-sm font-semibold text-gray-900">Add Deal</h2>
            <p className="text-xs text-gray-400 mt-0.5">Stage: {stageName}</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-lg leading-none">✕</button>
        </div>

        <form onSubmit={submit} className="p-5 space-y-3">
          {err && (
            <div className="rounded bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">{err}</div>
          )}

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Deal Title *</label>
            <input
              className={inputCls}
              value={form.title}
              onChange={(e) => set('title', e.target.value)}
              autoFocus
              placeholder="e.g. Acme Corp — Enterprise plan"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Contact *</label>
            <select
              className={inputCls}
              value={form.contactId}
              onChange={(e) => set('contactId', e.target.value)}
            >
              <option value="">— Select contact —</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.firstName} {c.lastName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Value (USD)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              className={inputCls}
              placeholder="0.00"
              value={form.value}
              onChange={(e) => set('value', e.target.value)}
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-sm text-gray-600 hover:text-gray-900"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-1.5 text-sm font-medium bg-indigo-600 text-white rounded hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? 'Adding…' : 'Add Deal'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
