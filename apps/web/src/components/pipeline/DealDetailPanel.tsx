import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../../lib/api'
import { ActivityTimeline } from '../common/ActivityTimeline'
import { LogActivityModal, LOG_TYPES, LOG_META, type LogType } from '../common/LogActivityModal'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface DealStage    { id: string; name: string; probability: number; color: string | null }
interface DealPipeline { id: string; name: string }
interface DealContact  { id: string; firstName: string; lastName: string }
interface DealAccount  { id: string; name: string }
interface DealOwner    { id: string; firstName: string; lastName: string }

interface Deal {
  id:                string
  title:             string
  value:             number
  currency:          string
  probability:       number
  expectedCloseDate: string | null
  closedAt:          string | null
  stageEnteredAt:    string | null
  createdAt:         string
  updatedAt:         string
  contact:           DealContact  | null
  account:           DealAccount  | null
  stage:             DealStage    | null
  pipeline:          DealPipeline | null
  owner:             DealOwner    | null
}

interface Props {
  dealId:   string
  onClose:  () => void
  onUpdate: () => void   // tell parent to refresh board
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatCurrency(v: number, currency = 'USD') {
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`
  if (v >= 1_000)     return `$${(v / 1_000).toFixed(1)}K`
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(v)
}

function formatDate(iso: string | null) {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

function daysAgo(iso: string | null): number {
  if (!iso) return 0
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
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

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

const TABS = ['Activity', 'Tasks'] as const
type Tab = typeof TABS[number]

export function DealDetailPanel({ dealId, onClose, onUpdate }: Props) {
  const navigate = useNavigate()
  const [deal, setDeal]         = useState<Deal | null>(null)
  const [loading, setLoading]   = useState(true)
  const [activeTab, setActiveTab] = useState<Tab>('Activity')
  const [noteText, setNoteText] = useState('')
  const [savingNote, setSavingNote] = useState(false)
  const [noteKey, setNoteKey]   = useState(0)   // bumped to re-fetch timeline
  const [logModal, setLogModal] = useState<LogType | null>(null)

  const fetchDeal = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.get<{ data: Deal }>(`/deals/${dealId}`)
      setDeal(res.data.data)
    } catch {
      setDeal(null)
    } finally {
      setLoading(false)
    }
  }, [dealId])

  useEffect(() => { fetchDeal() }, [fetchDeal])

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  async function saveNote() {
    if (!noteText.trim()) return
    setSavingNote(true)
    try {
      await api.post('/activities', {
        type:        'NOTE',
        body:        noteText.trim(),
        relatedId:   dealId,
        relatedType: 'DEAL',
      })
      setNoteText('')
      setNoteKey((k) => k + 1)
    } finally {
      setSavingNote(false)
    }
  }

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40 bg-black/20"
        onClick={onClose}
      />

      {/* Panel */}
      <div className="fixed inset-y-0 right-0 z-50 flex flex-col w-full max-w-lg bg-white shadow-2xl">

        {/* Header */}
        <div className="flex items-start justify-between px-5 py-4 border-b border-gray-100 flex-shrink-0">
          <div className="min-w-0 pr-4">
            {loading ? (
              <div className="h-5 w-48 bg-gray-200 rounded animate-pulse" />
            ) : (
              <h2 className="text-base font-semibold text-gray-900 truncate">{deal?.title ?? '—'}</h2>
            )}
            {deal?.stage && (
              <span
                className="inline-flex items-center mt-1 px-2 py-0.5 rounded-full text-xs font-medium text-white"
                style={{ backgroundColor: deal.stage.color ?? '#6366f1' }}
              >
                {deal.stage.name}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            {deal && (
              <button
                onClick={() => navigate(`/deals/${deal.id}`)}
                className="text-xs text-indigo-600 hover:text-indigo-800 font-medium"
                title="Open full deal page"
              >
                Open ↗
              </button>
            )}
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
          </div>
        </div>

        {/* Deal meta */}
        {!loading && deal && (
          <div className="px-5 py-3 border-b border-gray-100 grid grid-cols-2 gap-x-4 gap-y-2 flex-shrink-0">
            <MetaRow label="Value"    value={formatCurrency(Number(deal.value), deal.currency)} />
            <MetaRow label="Probability" value={`${deal.probability}%`} />
            <MetaRow label="Pipeline" value={deal.pipeline?.name ?? '—'} />
            <MetaRow label="Stage age" value={`${daysAgo(deal.stageEnteredAt)}d`} />
            <MetaRow
              label="Contact"
              value={deal.contact ? `${deal.contact.firstName} ${deal.contact.lastName}` : '—'}
              linkTo={deal.contact ? `/contacts/${deal.contact.id}` : undefined}
              navigate={navigate}
            />
            <MetaRow
              label="Account"
              value={deal.account?.name ?? '—'}
              linkTo={deal.account ? `/accounts/${deal.account.id}` : undefined}
              navigate={navigate}
            />
            <MetaRow label="Close date" value={formatDate(deal.expectedCloseDate)} />
            {deal.closedAt && (
              <MetaRow label="Closed"   value={formatDate(deal.closedAt)} />
            )}
            {deal.owner && (
              <div className="col-span-2 flex items-center gap-2">
                <span className="text-xs text-gray-400">Owner</span>
                <span className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-white text-xs font-bold ${avatarColor(deal.owner.id)}`}>
                  {deal.owner.firstName[0]}{deal.owner.lastName[0]}
                </span>
                <span className="text-xs text-gray-700">{deal.owner.firstName} {deal.owner.lastName}</span>
              </div>
            )}
          </div>
        )}

        {/* Tabs */}
        <div className="flex border-b border-gray-100 flex-shrink-0">
          {TABS.map((t) => (
            <button
              key={t}
              onClick={() => setActiveTab(t)}
              className={[
                'px-5 py-2.5 text-sm font-medium transition-colors',
                activeTab === t
                  ? 'border-b-2 border-indigo-600 text-indigo-600'
                  : 'text-gray-500 hover:text-gray-700',
              ].join(' ')}
            >
              {t}
            </button>
          ))}
        </div>

        {/* Tab body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {activeTab === 'Activity' && (
            <div className="space-y-4">
              {/* Log action buttons */}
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

              {/* Quick note */}
              <div className="space-y-2">
                <textarea
                  rows={2}
                  className="block w-full rounded border border-gray-300 px-2.5 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500 resize-none"
                  placeholder="Add a note…"
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                />
                <div className="flex justify-end">
                  <button
                    disabled={savingNote || !noteText.trim()}
                    onClick={saveNote}
                    className="px-3 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {savingNote ? 'Saving…' : 'Save Note'}
                  </button>
                </div>
              </div>

              <ActivityTimeline
                key={noteKey}
                relatedId={dealId}
                relatedType="DEAL"
              />
            </div>
          )}

          {activeTab === 'Tasks' && (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <p className="text-sm text-gray-400">Tasks coming in S11</p>
              <p className="text-xs text-gray-300 mt-1">Reminders and follow-up tasks will appear here</p>
            </div>
          )}
        </div>

        {/* Footer action */}
        {deal && (
          <div className="px-5 py-3 border-t border-gray-100 flex-shrink-0">
            <button
              onClick={() => { onUpdate(); onClose() }}
              className="w-full text-xs text-gray-400 hover:text-gray-600"
            >
              Refresh board
            </button>
          </div>
        )}
      </div>

      {/* Log activity modal */}
      {logModal && (
        <LogActivityModal
          type={logModal}
          relatedId={dealId}
          relatedType="DEAL"
          onClose={() => setLogModal(null)}
          onLogged={() => {
            setLogModal(null)
            setNoteKey((k) => k + 1)
          }}
        />
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// MetaRow helper
// ---------------------------------------------------------------------------

function MetaRow({
  label,
  value,
  linkTo,
  navigate,
}: {
  label:    string
  value:    string
  linkTo?:  string
  navigate?: (path: string) => void
}) {
  return (
    <div>
      <span className="text-xs text-gray-400">{label}</span>
      {linkTo && navigate ? (
        <button
          onClick={() => navigate(linkTo)}
          className="block text-xs font-medium text-indigo-600 hover:underline truncate max-w-full"
        >
          {value}
        </button>
      ) : (
        <p className="text-xs font-medium text-gray-800 truncate">{value}</p>
      )}
    </div>
  )
}
