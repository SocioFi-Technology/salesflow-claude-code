import { useState, useEffect, useCallback, useRef } from 'react'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Stage {
  id:          string
  name:        string
  probability: number
  order:       number
  color:       string | null
  slaDays:     number | null
  archivedAt:  string | null
}

interface Pipeline {
  id:        string
  name:      string
  isDefault: boolean
  stages:    Stage[]
}

interface LeadSource {
  label:    string
  enabled:  boolean
}

interface ScoringWeights {
  profile:    number
  engagement: number
  recency:    number
  pipeline:   number
}

interface UserRow {
  id:          string
  email:       string
  firstName:   string
  lastName:    string
  role:        string
  isActive:    boolean
  lastLoginAt: string | null
  createdAt:   string
}

interface ApiKeyRow {
  id:         string
  name:       string
  keyPrefix:  string
  userId:     string
  createdAt:  string
  lastUsedAt: string | null
  revokedAt:  string | null
  key?:       string   // only present right after creation
}

type Tab = 'stages' | 'sources' | 'users' | 'weights' | 'embed'

const TABS: { id: Tab; label: string }[] = [
  { id: 'stages',  label: 'Pipeline Stages' },
  { id: 'sources', label: 'Lead Sources' },
  { id: 'users',   label: 'Users' },
  { id: 'weights', label: 'AI Scoring Weights' },
  { id: 'embed',   label: 'Embed & API' },
]

const ROLES = ['ADMIN', 'MANAGER', 'REP', 'VIEWER'] as const

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function cls(...c: (string | false | undefined)[]) { return c.filter(Boolean).join(' ') }

function Spinner() {
  return (
    <div className="flex justify-center py-12">
      <div className="w-6 h-6 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
    </div>
  )
}

function SaveBtn({ loading, onClick }: { loading: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      disabled={loading}
      className="px-4 py-2 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 disabled:opacity-50"
    >
      {loading ? 'Saving…' : 'Save changes'}
    </button>
  )
}

// ---------------------------------------------------------------------------
// Tab: Pipeline Stages
// ---------------------------------------------------------------------------

function StagesTab() {
  const [pipelines, setPipelines]   = useState<Pipeline[]>([])
  const [loading, setLoading]       = useState(true)
  const [activePipeline, setActivePipeline] = useState<string>('')
  const [editingId, setEditingId]   = useState<string | null>(null)
  const [editData, setEditData]     = useState<Partial<Stage>>({})
  const [addingNew, setAddingNew]   = useState(false)
  const [newStage, setNewStage]     = useState({ name: '', probability: 0, color: '#6366f1', slaDays: '' })
  const [saving, setSaving]         = useState(false)
  const [dragId, setDragId]         = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.get('/pipelines')
      const list = (res.data as { data: Pipeline[] }).data ?? []
      setPipelines(list)
      if (list.length && !activePipeline) setActivePipeline(list[0].id)
    } finally {
      setLoading(false)
    }
  }, [activePipeline])

  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const currentPipeline = pipelines.find((p) => p.id === activePipeline)
  const activeStages    = (currentPipeline?.stages ?? []).filter((s) => !s.archivedAt)

  async function saveEdit(stageId: string) {
    setSaving(true)
    try {
      await api.put(`/pipelines/${activePipeline}/stages/${stageId}`, editData)
      setEditingId(null)
      await load()
    } finally {
      setSaving(false)
    }
  }

  async function archive(stageId: string) {
    if (!confirm('Archive this stage? Existing deals will keep the stage reference.')) return
    await api.delete(`/pipelines/${activePipeline}/stages/${stageId}`)
    await load()
  }

  async function addStage() {
    if (!newStage.name.trim()) return
    setSaving(true)
    try {
      await api.post(`/pipelines/${activePipeline}/stages`, {
        name:        newStage.name.trim(),
        probability: Number(newStage.probability),
        order:       activeStages.length,
        color:       newStage.color || null,
        slaDays:     newStage.slaDays ? Number(newStage.slaDays) : null,
      })
      setAddingNew(false)
      setNewStage({ name: '', probability: 0, color: '#6366f1', slaDays: '' })
      await load()
    } finally {
      setSaving(false)
    }
  }

  // Drag-to-reorder helpers
  function onDragStart(id: string) { setDragId(id) }
  function onDragOver(e: React.DragEvent) { e.preventDefault() }
  async function onDrop(targetId: string) {
    if (!dragId || dragId === targetId) { setDragId(null); return }
    const ordered = [...activeStages]
    const fromIdx = ordered.findIndex((s) => s.id === dragId)
    const toIdx   = ordered.findIndex((s) => s.id === targetId)
    const [moved] = ordered.splice(fromIdx, 1)
    ordered.splice(toIdx, 0, moved)
    const reordered = ordered.map((s, i) => ({ id: s.id, order: i }))
    setDragId(null)
    await api.put(`/pipelines/${activePipeline}/stages`, { stages: reordered })
    await load()
  }

  if (loading) return <Spinner />

  return (
    <div className="space-y-4">
      {/* Pipeline selector */}
      <div className="flex gap-2 flex-wrap">
        {pipelines.map((p) => (
          <button
            key={p.id}
            onClick={() => setActivePipeline(p.id)}
            className={cls(
              'px-3 py-1.5 rounded-lg text-sm font-medium border',
              p.id === activePipeline
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white text-gray-700 border-gray-200 hover:border-indigo-400',
            )}
          >
            {p.name}{p.isDefault ? ' (default)' : ''}
          </button>
        ))}
      </div>

      {/* Stages list */}
      <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
        {activeStages.length === 0 && (
          <p className="px-5 py-8 text-center text-sm text-gray-400">No active stages</p>
        )}
        {activeStages.map((stage) => (
          <div
            key={stage.id}
            draggable
            onDragStart={() => onDragStart(stage.id)}
            onDragOver={onDragOver}
            onDrop={() => onDrop(stage.id)}
            className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 cursor-grab"
          >
            {/* Drag handle */}
            <span className="text-gray-300 select-none">⠿</span>

            {/* Color swatch */}
            <span
              className="w-3 h-3 rounded-full flex-shrink-0"
              style={{ backgroundColor: stage.color ?? '#94a3b8' }}
            />

            {editingId === stage.id ? (
              <div className="flex-1 flex flex-wrap gap-2 items-center">
                <input
                  value={editData.name ?? stage.name}
                  onChange={(e) => setEditData((d) => ({ ...d, name: e.target.value }))}
                  className="border border-gray-300 rounded px-2 py-1 text-sm w-36"
                />
                <input
                  type="number" min={0} max={100}
                  value={editData.probability ?? stage.probability}
                  onChange={(e) => setEditData((d) => ({ ...d, probability: Number(e.target.value) }))}
                  className="border border-gray-300 rounded px-2 py-1 text-sm w-20"
                  placeholder="Prob %"
                />
                <input
                  type="color"
                  value={editData.color ?? stage.color ?? '#6366f1'}
                  onChange={(e) => setEditData((d) => ({ ...d, color: e.target.value }))}
                  className="w-8 h-8 cursor-pointer rounded border border-gray-300"
                />
                <input
                  type="number" min={1}
                  value={editData.slaDays ?? stage.slaDays ?? ''}
                  onChange={(e) => setEditData((d) => ({ ...d, slaDays: e.target.value ? Number(e.target.value) : null }))}
                  className="border border-gray-300 rounded px-2 py-1 text-sm w-20"
                  placeholder="SLA days"
                />
                <button
                  onClick={() => saveEdit(stage.id)}
                  disabled={saving}
                  className="px-3 py-1 bg-indigo-600 text-white text-xs rounded"
                >
                  Save
                </button>
                <button
                  onClick={() => setEditingId(null)}
                  className="px-3 py-1 text-gray-500 text-xs"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div className="flex-1 flex items-center gap-3">
                <span className="text-sm font-medium text-gray-800 w-40 truncate">{stage.name}</span>
                <span className="text-xs text-gray-400">{stage.probability}% prob</span>
                {stage.slaDays && (
                  <span className="text-xs text-gray-400">{stage.slaDays}d SLA</span>
                )}
              </div>
            )}

            {editingId !== stage.id && (
              <div className="flex gap-2 ml-auto">
                <button
                  onClick={() => { setEditingId(stage.id); setEditData({}) }}
                  className="text-xs text-indigo-600 hover:underline"
                >
                  Edit
                </button>
                <button
                  onClick={() => archive(stage.id)}
                  className="text-xs text-red-500 hover:underline"
                >
                  Archive
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Add new stage */}
      {addingNew ? (
        <div className="bg-white rounded-xl border border-indigo-200 p-4 space-y-3">
          <p className="text-sm font-medium text-gray-700">New Stage</p>
          <div className="flex flex-wrap gap-2">
            <input
              value={newStage.name}
              onChange={(e) => setNewStage((s) => ({ ...s, name: e.target.value }))}
              placeholder="Stage name"
              className="border border-gray-300 rounded px-2 py-1 text-sm flex-1 min-w-0"
            />
            <input
              type="number" min={0} max={100}
              value={newStage.probability}
              onChange={(e) => setNewStage((s) => ({ ...s, probability: Number(e.target.value) }))}
              placeholder="Prob %"
              className="border border-gray-300 rounded px-2 py-1 text-sm w-20"
            />
            <input
              type="color"
              value={newStage.color}
              onChange={(e) => setNewStage((s) => ({ ...s, color: e.target.value }))}
              className="w-9 h-9 rounded border border-gray-300 cursor-pointer"
            />
            <input
              type="number" min={1}
              value={newStage.slaDays}
              onChange={(e) => setNewStage((s) => ({ ...s, slaDays: e.target.value }))}
              placeholder="SLA days"
              className="border border-gray-300 rounded px-2 py-1 text-sm w-24"
            />
          </div>
          <div className="flex gap-2">
            <button
              onClick={addStage}
              disabled={saving || !newStage.name.trim()}
              className="px-4 py-1.5 bg-indigo-600 text-white text-sm rounded-lg disabled:opacity-50"
            >
              {saving ? 'Adding…' : 'Add Stage'}
            </button>
            <button onClick={() => setAddingNew(false)} className="text-sm text-gray-500">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          onClick={() => setAddingNew(true)}
          className="flex items-center gap-2 text-sm text-indigo-600 hover:text-indigo-800 font-medium"
        >
          <span className="text-lg leading-none">+</span> Add Stage
        </button>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tab: Lead Sources
// ---------------------------------------------------------------------------

function LeadSourcesTab() {
  const [sources, setSources] = useState<LeadSource[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving]   = useState(false)
  const [newLabel, setNewLabel] = useState('')

  useEffect(() => {
    api.get('/settings/lead-sources').then((res) => {
      const raw: string[] = (res.data as { data: string[] }).data ?? []
      setSources(raw.map((l) => ({ label: l, enabled: true })))
      setLoading(false)
    })
  }, [])

  async function save() {
    setSaving(true)
    try {
      const enabled = sources.filter((s) => s.enabled).map((s) => s.label)
      await api.put('/settings/lead-sources', { sources: enabled.length ? enabled : sources.map((s) => s.label) })
    } finally {
      setSaving(false)
    }
  }

  function addSource() {
    const trimmed = newLabel.trim().toUpperCase().replace(/\s+/g, '_')
    if (!trimmed || sources.find((s) => s.label === trimmed)) return
    setSources((prev) => [...prev, { label: trimmed, enabled: true }])
    setNewLabel('')
  }

  function toggleSource(label: string) {
    setSources((prev) => prev.map((s) => s.label === label ? { ...s, enabled: !s.enabled } : s))
  }

  function moveSource(idx: number, dir: -1 | 1) {
    const next = [...sources]
    const swap = idx + dir
    if (swap < 0 || swap >= next.length) return
    ;[next[idx], next[swap]] = [next[swap], next[idx]]
    setSources(next)
  }

  if (loading) return <Spinner />

  return (
    <div className="space-y-4 max-w-lg">
      <p className="text-sm text-gray-500">
        Manage the lead source options shown in forms and lead records.
        Disabled sources are hidden from new leads but existing data is preserved.
      </p>
      <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
        {sources.map((s, idx) => (
          <div key={s.label} className="flex items-center gap-3 px-4 py-2.5">
            <input
              type="checkbox"
              checked={s.enabled}
              onChange={() => toggleSource(s.label)}
              className="accent-indigo-600"
            />
            <span className={cls('flex-1 text-sm', !s.enabled && 'text-gray-400 line-through')}>
              {s.label}
            </span>
            <button onClick={() => moveSource(idx, -1)} disabled={idx === 0} className="text-gray-400 hover:text-gray-600 disabled:opacity-30 text-xs px-1">▲</button>
            <button onClick={() => moveSource(idx, 1)} disabled={idx === sources.length - 1} className="text-gray-400 hover:text-gray-600 disabled:opacity-30 text-xs px-1">▼</button>
          </div>
        ))}
        {sources.length === 0 && (
          <p className="text-sm text-gray-400 px-4 py-6 text-center">No sources yet</p>
        )}
      </div>

      {/* Add new */}
      <div className="flex gap-2">
        <input
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && addSource()}
          placeholder="New source label (e.g. LINKEDIN)"
          className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm"
        />
        <button
          onClick={addSource}
          disabled={!newLabel.trim()}
          className="px-4 py-2 bg-white border border-gray-300 text-sm rounded-lg hover:bg-gray-50 disabled:opacity-40"
        >
          Add
        </button>
      </div>

      <SaveBtn loading={saving} onClick={save} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tab: Users
// ---------------------------------------------------------------------------

function UsersTab() {
  const { user: currentUser } = useAuth()
  const [users, setUsers]     = useState<UserRow[]>([])
  const [loading, setLoading] = useState(true)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviting, setInviting]       = useState(false)
  const [inviteMsg, setInviteMsg]     = useState('')

  const load = useCallback(async () => {
    const res = await api.get('/settings/users')
    setUsers((res.data as { data: UserRow[] }).data ?? [])
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  async function changeRole(userId: string, role: string) {
    await api.patch(`/settings/users/${userId}/role`, { role })
    await load()
  }

  async function toggleActive(user: UserRow) {
    if (user.isActive) {
      await api.patch(`/settings/users/${user.id}/deactivate`)
    } else {
      await api.patch(`/settings/users/${user.id}/reactivate`)
    }
    await load()
  }

  async function sendInvite() {
    if (!inviteEmail.trim()) return
    setInviting(true)
    try {
      await api.post('/settings/users/invite', { email: inviteEmail.trim() })
      setInviteMsg(`Invite sent to ${inviteEmail.trim()}`)
      setInviteEmail('')
    } catch {
      setInviteMsg('Failed to send invite')
    } finally {
      setInviting(false)
    }
  }

  if (loading) return <Spinner />

  return (
    <div className="space-y-6">
      {/* Users table */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-xs text-gray-500 uppercase tracking-wide">
            <tr>
              <th className="px-4 py-3 text-left">Name</th>
              <th className="px-4 py-3 text-left">Email</th>
              <th className="px-4 py-3 text-left">Role</th>
              <th className="px-4 py-3 text-left">Status</th>
              <th className="px-4 py-3 text-left">Last login</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {users.map((u) => (
              <tr key={u.id} className="hover:bg-gray-50">
                <td className="px-4 py-3 font-medium text-gray-800">
                  {u.firstName} {u.lastName}
                  {u.id === currentUser?.id && (
                    <span className="ml-1.5 text-xs text-indigo-500">(you)</span>
                  )}
                </td>
                <td className="px-4 py-3 text-gray-500">{u.email}</td>
                <td className="px-4 py-3">
                  {u.id === currentUser?.id ? (
                    <span className="text-gray-500">{u.role}</span>
                  ) : (
                    <select
                      value={u.role}
                      onChange={(e) => changeRole(u.id, e.target.value)}
                      className="border border-gray-200 rounded px-2 py-1 text-xs bg-white"
                    >
                      {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                  )}
                </td>
                <td className="px-4 py-3">
                  <span className={cls(
                    'inline-flex px-2 py-0.5 rounded-full text-xs font-medium',
                    u.isActive ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-500',
                  )}>
                    {u.isActive ? 'Active' : 'Inactive'}
                  </span>
                </td>
                <td className="px-4 py-3 text-gray-400 text-xs">
                  {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleDateString() : '—'}
                </td>
                <td className="px-4 py-3 text-right">
                  {u.id !== currentUser?.id && (
                    <button
                      onClick={() => toggleActive(u)}
                      className={cls(
                        'text-xs',
                        u.isActive ? 'text-red-500 hover:underline' : 'text-green-600 hover:underline',
                      )}
                    >
                      {u.isActive ? 'Deactivate' : 'Reactivate'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Invite */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3 max-w-md">
        <p className="text-sm font-medium text-gray-700">Invite new user</p>
        <div className="flex gap-2">
          <input
            type="email"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && sendInvite()}
            placeholder="user@company.com"
            className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm"
          />
          <button
            onClick={sendInvite}
            disabled={inviting || !inviteEmail.trim()}
            className="px-4 py-2 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 disabled:opacity-50"
          >
            {inviting ? 'Sending…' : 'Invite'}
          </button>
        </div>
        {inviteMsg && <p className="text-xs text-green-600">{inviteMsg}</p>}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tab: AI Scoring Weights
// ---------------------------------------------------------------------------

function ScoringWeightsTab() {
  const [weights, setWeights] = useState<ScoringWeights>({ profile: 20, engagement: 35, recency: 25, pipeline: 20 })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving]   = useState(false)
  const [msg, setMsg]         = useState('')

  useEffect(() => {
    api.get('/settings/scoring-weights').then((res) => {
      const w = (res.data as { data: ScoringWeights }).data
      if (w) setWeights(w)
      setLoading(false)
    })
  }, [])

  const total = weights.profile + weights.engagement + weights.recency + weights.pipeline

  function setW(key: keyof ScoringWeights, val: number) {
    setWeights((w) => ({ ...w, [key]: val }))
    setMsg('')
  }

  async function save() {
    if (total !== 100) { setMsg('Weights must sum to 100'); return }
    setSaving(true)
    try {
      await api.put('/settings/scoring-weights', weights)
      setMsg('Saved. Full re-score triggered in background.')
    } catch (e: unknown) {
      setMsg((e as { message?: string }).message ?? 'Error saving')
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <Spinner />

  const DIMS: { key: keyof ScoringWeights; label: string; desc: string; color: string }[] = [
    { key: 'profile',    label: 'Profile completeness', desc: 'Phone, title, company, LinkedIn filled in', color: 'bg-blue-500' },
    { key: 'engagement', label: 'Engagement',            desc: 'Activity count over last 30 days',          color: 'bg-purple-500' },
    { key: 'recency',    label: 'Recency',               desc: 'Days since last activity (decaying)',        color: 'bg-amber-500' },
    { key: 'pipeline',   label: 'Pipeline stage',        desc: 'Stage probability × weight',                color: 'bg-green-500' },
  ]

  return (
    <div className="space-y-5 max-w-xl">
      <p className="text-sm text-gray-500">
        Adjust the contribution of each signal to the 0–100 lead score.
        Weights must sum to exactly 100. Saving triggers a full re-score of all leads.
      </p>

      {DIMS.map(({ key, label, desc, color }) => (
        <div key={key} className="space-y-1">
          <div className="flex justify-between items-baseline">
            <div>
              <span className="text-sm font-medium text-gray-800">{label}</span>
              <span className="ml-2 text-xs text-gray-400">{desc}</span>
            </div>
            <span className={cls('text-sm font-bold', total !== 100 ? 'text-red-500' : 'text-gray-800')}>
              {weights[key]}%
            </span>
          </div>
          <input
            type="range"
            min={0} max={100}
            value={weights[key]}
            onChange={(e) => setW(key, Number(e.target.value))}
            className={cls('w-full h-2 rounded-full appearance-none cursor-pointer', color)}
          />
        </div>
      ))}

      {/* Total indicator */}
      <div className={cls(
        'flex items-center gap-2 text-sm font-medium px-4 py-2 rounded-lg',
        total === 100 ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600',
      )}>
        <span>{total === 100 ? '✓' : '✗'}</span>
        <span>Total: {total} / 100{total !== 100 ? ` (${total > 100 ? 'over' : 'under'} by ${Math.abs(total - 100)})` : ''}</span>
      </div>

      {msg && <p className="text-sm text-indigo-600">{msg}</p>}

      <SaveBtn loading={saving} onClick={save} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tab: Embed & API
// ---------------------------------------------------------------------------

function EmbedApiTab() {
  const [keys, setKeys]       = useState<ApiKeyRow[]>([])
  const [loading, setLoading] = useState(true)
  const [newKeyName, setNewKeyName] = useState('')
  const [creating, setCreating]     = useState(false)
  const [newKeyVal, setNewKeyVal]   = useState<string | null>(null)
  const [copied, setCopied]         = useState(false)
  const copyRef = useRef<HTMLTextAreaElement>(null)

  const embedOrigin = typeof window !== 'undefined'
    ? window.location.origin.replace(':5173', ':3000')
    : 'https://your-salesflow.com'

  const embedSnippet = `<script src="${embedOrigin}/embed.js" data-form-id="FORM_ID"></script>`

  const load = useCallback(async () => {
    const res = await api.get('/settings/api-keys')
    setKeys((res.data as { data: ApiKeyRow[] }).data ?? [])
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  async function createKey() {
    if (!newKeyName.trim()) return
    setCreating(true)
    try {
      const res = await api.post('/settings/api-keys', { name: newKeyName.trim() })
      setNewKeyVal((res.data as { data: ApiKeyRow }).data.key ?? null)
      setNewKeyName('')
      await load()
    } finally {
      setCreating(false)
    }
  }

  async function revokeKey(id: string, name: string) {
    if (!confirm(`Revoke API key "${name}"? Any integrations using it will stop working.`)) return
    await api.delete(`/settings/api-keys/${id}`)
    await load()
  }

  async function copySnippet() {
    await navigator.clipboard.writeText(embedSnippet)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  if (loading) return <Spinner />

  return (
    <div className="space-y-8 max-w-2xl">
      {/* Embed snippet */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-gray-800">Embed Script</h3>
        <p className="text-sm text-gray-500">
          Paste this snippet into any webpage to embed your lead capture form.
          Replace <code className="bg-gray-100 px-1 rounded text-xs">FORM_ID</code> with the ID from the Forms page.
        </p>
        <div className="relative">
          <textarea
            ref={copyRef}
            readOnly
            rows={2}
            value={embedSnippet}
            className="w-full font-mono text-xs bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 resize-none"
          />
          <button
            onClick={copySnippet}
            className="absolute top-2 right-2 px-2 py-1 bg-white border border-gray-200 rounded text-xs text-gray-600 hover:bg-gray-50"
          >
            {copied ? '✓ Copied' : 'Copy'}
          </button>
        </div>
      </section>

      {/* API keys */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-gray-800">API Keys</h3>
        <p className="text-sm text-gray-500">
          Use API keys to authenticate server-to-server requests. Keys are shown only once at creation.
        </p>

        {/* New key revealed banner */}
        {newKeyVal && (
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 space-y-2">
            <p className="text-sm font-medium text-amber-800">⚠ Copy your new API key now — it won't be shown again.</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs bg-white border border-amber-200 rounded px-2 py-1.5 font-mono break-all">
                {newKeyVal}
              </code>
              <button
                onClick={() => { navigator.clipboard.writeText(newKeyVal); }}
                className="px-3 py-1.5 bg-amber-600 text-white text-xs rounded hover:bg-amber-700"
              >
                Copy
              </button>
            </div>
            <button onClick={() => setNewKeyVal(null)} className="text-xs text-amber-600 underline">
              I've saved it
            </button>
          </div>
        )}

        {/* Existing keys */}
        {keys.length > 0 && (
          <div className="bg-white rounded-xl border border-gray-200 divide-y divide-gray-100">
            {keys.map((k) => (
              <div key={k.id} className="flex items-center gap-3 px-4 py-3">
                <div className="flex-1">
                  <p className="text-sm font-medium text-gray-800">{k.name}</p>
                  <p className="text-xs text-gray-400">
                    Prefix: <code className="font-mono">sk_{k.keyPrefix}_…</code>
                    {' · '}
                    Created {new Date(k.createdAt).toLocaleDateString()}
                    {k.lastUsedAt && ` · Last used ${new Date(k.lastUsedAt).toLocaleDateString()}`}
                  </p>
                </div>
                {k.revokedAt ? (
                  <span className="text-xs text-red-400 bg-red-50 px-2 py-0.5 rounded-full">Revoked</span>
                ) : (
                  <button
                    onClick={() => revokeKey(k.id, k.name)}
                    className="text-xs text-red-500 hover:underline"
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Create new */}
        <div className="flex gap-2">
          <input
            value={newKeyName}
            onChange={(e) => setNewKeyName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && createKey()}
            placeholder="Key name (e.g. Production integration)"
            className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm"
          />
          <button
            onClick={createKey}
            disabled={creating || !newKeyName.trim()}
            className="px-4 py-2 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 disabled:opacity-50"
          >
            {creating ? 'Creating…' : 'Generate Key'}
          </button>
        </div>
      </section>
    </div>
  )
}

// ---------------------------------------------------------------------------
// SettingsPage
// ---------------------------------------------------------------------------

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState<Tab>('stages')

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Settings</h1>
        <p className="mt-1 text-sm text-gray-500">Admin configuration — pipeline stages, users, AI scoring, and integrations.</p>
      </div>

      {/* Tabs */}
      <div className="border-b border-gray-200">
        <nav className="-mb-px flex gap-0 overflow-x-auto">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cls(
                'whitespace-nowrap px-4 py-2.5 text-sm font-medium border-b-2 transition-colors',
                activeTab === tab.id
                  ? 'border-indigo-600 text-indigo-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300',
              )}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      {/* Tab content */}
      <div>
        {activeTab === 'stages'  && <StagesTab />}
        {activeTab === 'sources' && <LeadSourcesTab />}
        {activeTab === 'users'   && <UsersTab />}
        {activeTab === 'weights' && <ScoringWeightsTab />}
        {activeTab === 'embed'   && <EmbedApiTab />}
      </div>
    </div>
  )
}
