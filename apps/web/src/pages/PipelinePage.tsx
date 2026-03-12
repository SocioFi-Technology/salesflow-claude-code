import { useState, useEffect, useCallback, useRef, memo } from 'react'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  closestCenter,
  type DragStartEvent,
  type DragEndEvent,
} from '@dnd-kit/core'
import { useDroppable, useDraggable } from '@dnd-kit/core'
import { api } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { DealDetailPanel } from '../components/pipeline/DealDetailPanel'
import { QuickAddDealModal } from '../components/pipeline/QuickAddDealModal'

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
}

interface DealContact { id: string; firstName: string; lastName: string }
interface DealAccount { id: string; name: string }
interface DealOwner   { id: string; firstName: string; lastName: string }

interface Deal {
  id:             string
  title:          string
  value:          number
  currency:       string
  probability:    number
  stageId:        string | null
  stageEnteredAt: string | null
  contact:        DealContact | null
  account:        DealAccount | null
  owner:          DealOwner   | null
  stage: {
    id:          string
    name:        string
    probability: number
    color:       string | null
    slaDays?:    number | null
  } | null
}

interface Pipeline {
  id:        string
  name:      string
  isDefault: boolean
  stages:    Stage[]
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatCurrency(v: number) {
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`
  if (v >= 1_000)     return `$${(v / 1_000).toFixed(1)}K`
  return `$${Math.round(v)}`
}

function daysInStage(stageEnteredAt: string | null): number {
  if (!stageEnteredAt) return 0
  return Math.floor((Date.now() - new Date(stageEnteredAt).getTime()) / 86_400_000)
}

function slaStatus(days: number, slaDays: number | null | undefined): 'ok' | 'warning' | 'over' | null {
  if (!slaDays) return null
  if (days >= slaDays)           return 'over'
  if (days >= slaDays * 0.8)     return 'warning'
  return 'ok'
}

const SLA_DOT: Record<'ok' | 'warning' | 'over', string> = {
  ok:      'bg-green-400',
  warning: 'bg-amber-400',
  over:    'bg-red-500',
}

function scoreBadge(probability: number) {
  if (probability >= 75) return { label: 'Hot',  cls: 'bg-red-100 text-red-700'     }
  if (probability >= 50) return { label: 'Warm', cls: 'bg-amber-100 text-amber-700'  }
  return                        { label: 'Cold', cls: 'bg-blue-100 text-blue-700'    }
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
// DealCard  (pure display)
// ---------------------------------------------------------------------------

interface DealCardProps {
  deal:       Deal
  isDragging?: boolean
  onClick:    () => void
}

const DealCard = memo(function DealCard({ deal, isDragging = false, onClick }: DealCardProps) {
  const days   = daysInStage(deal.stageEnteredAt)
  const sla    = slaStatus(days, deal.stage?.slaDays)
  const badge  = scoreBadge(deal.probability)
  const initials = deal.owner
    ? `${deal.owner.firstName[0]}${deal.owner.lastName[0]}`
    : '?'

  return (
    <div
      onClick={onClick}
      className={[
        'bg-white rounded-lg border border-gray-200 p-3 cursor-pointer select-none',
        'hover:border-indigo-300 hover:shadow-sm transition-all',
        isDragging ? 'opacity-40 shadow-lg rotate-1' : '',
      ].join(' ')}
    >
      {/* Title */}
      <p className="text-sm font-semibold text-gray-900 leading-snug line-clamp-2">{deal.title}</p>

      {/* Company */}
      {deal.account && (
        <p className="text-xs text-gray-400 mt-0.5 truncate">{deal.account.name}</p>
      )}

      {/* Value + score badge */}
      <div className="flex items-center justify-between mt-2 gap-1">
        <span className="text-sm font-medium text-gray-700">
          {formatCurrency(Number(deal.value))}
        </span>
        <span className={`text-xs px-1.5 py-0.5 rounded-full font-medium ${badge.cls}`}>
          {badge.label}
        </span>
      </div>

      {/* Footer: owner avatar + days + SLA */}
      <div className="flex items-center justify-between mt-2">
        <div className="flex items-center gap-1.5">
          <span
            className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-white text-xs font-bold ${deal.owner ? avatarColor(deal.owner.id) : 'bg-gray-300'}`}
            title={deal.owner ? `${deal.owner.firstName} ${deal.owner.lastName}` : 'Unassigned'}
          >
            {initials}
          </span>
          <span className="text-xs text-gray-400">{days}d</span>
        </div>
        {sla && (
          <span
            className={`w-2 h-2 rounded-full ${SLA_DOT[sla]}`}
            title={sla === 'ok' ? 'Within SLA' : sla === 'warning' ? 'Near SLA limit' : 'Past SLA'}
          />
        )}
      </div>
    </div>
  )
})

// ---------------------------------------------------------------------------
// DraggableDealCard  (wraps DealCard with dnd-kit draggable)
// ---------------------------------------------------------------------------

function DraggableDealCard({ deal, onClick }: { deal: Deal; onClick: () => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: deal.id })

  return (
    <div ref={setNodeRef} {...listeners} {...attributes}>
      <DealCard deal={deal} isDragging={isDragging} onClick={() => { if (!isDragging) onClick() }} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// DroppableColumn
// ---------------------------------------------------------------------------

function DroppableColumn({
  stage,
  deals,
  onCardClick,
  onAddDeal,
}: {
  stage:       Stage
  deals:       Deal[]
  onCardClick: (id: string) => void
  onAddDeal:   (stageId: string, stageName: string) => void
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id })
  const totalValue = deals.reduce((s, d) => s + Number(d.value), 0)

  return (
    <div className="flex flex-col w-64 flex-shrink-0">
      {/* Header */}
      <div className="flex items-center justify-between px-1 py-2 mb-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-2.5 h-2.5 rounded-full flex-shrink-0"
            style={{ backgroundColor: stage.color ?? '#6366f1' }}
          />
          <span className="text-xs font-semibold text-gray-700 uppercase tracking-wide truncate">
            {stage.name}
          </span>
          <span className="flex-shrink-0 text-xs text-gray-400 bg-gray-100 rounded-full px-1.5 py-0.5 font-medium leading-none">
            {deals.length}
          </span>
        </div>
        <span className="text-xs text-gray-500 font-medium flex-shrink-0 ml-1">
          {formatCurrency(totalValue)}
        </span>
      </div>

      {/* Drop zone */}
      <div
        ref={setNodeRef}
        className={[
          'flex-1 min-h-28 rounded-lg p-1.5 space-y-2 transition-colors',
          isOver
            ? 'bg-indigo-50 ring-2 ring-indigo-300 ring-inset'
            : 'bg-gray-100/70',
        ].join(' ')}
      >
        {deals.map((deal) => (
          <DraggableDealCard
            key={deal.id}
            deal={deal}
            onClick={() => onCardClick(deal.id)}
          />
        ))}
        {deals.length === 0 && !isOver && (
          <div className="flex items-center justify-center h-14 text-xs text-gray-300 select-none">
            Drop here
          </div>
        )}
      </div>

      {/* Add deal */}
      <button
        onClick={() => onAddDeal(stage.id, stage.name)}
        className="mt-2 w-full flex items-center justify-center gap-1 py-1.5 text-xs text-gray-400 hover:text-indigo-600 hover:bg-white rounded-lg border border-dashed border-gray-200 hover:border-indigo-300 transition-colors"
      >
        + Add deal
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// PipelinePage
// ---------------------------------------------------------------------------

export default function PipelinePage() {
  const { user } = useAuth()

  const [pipelines, setPipelines]       = useState<Pipeline[]>([])
  const [activePipelineId, setActivePipelineId] = useState<string | null>(null)
  const [deals, setDeals]               = useState<Deal[]>([])
  const [loading, setLoading]           = useState(true)

  const [search, setSearch]             = useState('')
  const [ownerFilter, setOwnerFilter]   = useState('')
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [debouncedSearch, setDebouncedSearch] = useState('')

  const [activeDragId, setActiveDragId] = useState<string | null>(null)
  const [openDealId, setOpenDealId]     = useState<string | null>(null)
  const [quickAdd, setQuickAdd]         = useState<{ stageId: string; stageName: string } | null>(null)

  const prevDealsRef = useRef<Deal[]>([])

  const isManager = user?.role === 'ADMIN' || user?.role === 'MANAGER'

  // Debounce search
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => setDebouncedSearch(search), 300)
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current) }
  }, [search])

  // Fetch pipelines (once on mount)
  useEffect(() => {
    api
      .get<{ data: Pipeline[] }>('/pipelines')
      .then((res) => {
        const list = res.data.data
        setPipelines(list)
        const def = list.find((p) => p.isDefault) ?? list[0]
        if (def) setActivePipelineId(def.id)
      })
      .catch(() => {/* ignore */})
  }, [])

  // Fetch deals
  const fetchDeals = useCallback(async () => {
    if (!activePipelineId) return
    setLoading(true)
    try {
      const params = new URLSearchParams({ pipelineId: activePipelineId, limit: '200' })
      if (debouncedSearch) params.set('search',  debouncedSearch)
      if (ownerFilter)     params.set('ownerId', ownerFilter)
      const res = await api.get<{ data: { deals: Deal[] } }>(`/deals?${params}`)
      setDeals(res.data.data.deals)
    } catch {
      setDeals([])
    } finally {
      setLoading(false)
    }
  }, [activePipelineId, debouncedSearch, ownerFilter])

  useEffect(() => { fetchDeals() }, [fetchDeals])

  // ── DnD ──────────────────────────────────────────────────────────────────
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  )

  function handleDragStart(event: DragStartEvent) {
    setActiveDragId(String(event.active.id))
    prevDealsRef.current = deals
  }

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event
    setActiveDragId(null)
    if (!over || active.id === over.id) return

    const dealId     = String(active.id)
    const newStageId = String(over.id)

    const targetStage = activePipeline?.stages.find((s) => s.id === newStageId)
    if (!targetStage) return

    const draggedDeal = deals.find((d) => d.id === dealId)
    if (!draggedDeal || draggedDeal.stageId === newStageId) return

    // Optimistic
    setDeals((prev) =>
      prev.map((d) =>
        d.id === dealId
          ? {
              ...d,
              stageId:        newStageId,
              stageEnteredAt: new Date().toISOString(),
              probability:    targetStage.probability,
              stage: {
                id:          targetStage.id,
                name:        targetStage.name,
                probability: targetStage.probability,
                color:       targetStage.color,
                slaDays:     targetStage.slaDays,
              },
            }
          : d,
      ),
    )

    try {
      await api.patch(`/deals/${dealId}/stage`, { stageId: newStageId })
    } catch {
      setDeals(prevDealsRef.current)   // rollback
    }
  }

  // ── Derived ──────────────────────────────────────────────────────────────
  const activePipeline = pipelines.find((p) => p.id === activePipelineId) ?? null

  const dealsByStage = new Map<string, Deal[]>()
  if (activePipeline) {
    for (const s of activePipeline.stages) dealsByStage.set(s.id, [])
  }
  for (const d of deals) {
    if (d.stageId && dealsByStage.has(d.stageId)) {
      dealsByStage.get(d.stageId)!.push(d)
    }
  }

  const activeDeal = activeDragId ? (deals.find((d) => d.id === activeDragId) ?? null) : null

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="flex flex-col h-full overflow-hidden">

      {/* Top bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 border-b border-gray-200 bg-white flex-shrink-0">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-semibold text-gray-900">Pipeline</h1>
          {pipelines.length > 1 && (
            <select
              value={activePipelineId ?? ''}
              onChange={(e) => setActivePipelineId(e.target.value)}
              className="text-sm rounded border border-gray-200 px-2 py-1 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              {pipelines.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          )}
          {activePipeline && (
            <span className="text-xs text-gray-400">
              {deals.length} deal{deals.length !== 1 ? 's' : ''}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <input
            type="search"
            placeholder="Search deals…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="rounded border border-gray-300 px-3 py-1.5 text-sm w-44 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          {isManager && (
            <input
              type="text"
              placeholder="Filter by owner ID"
              value={ownerFilter}
              onChange={(e) => setOwnerFilter(e.target.value)}
              className="rounded border border-gray-300 px-3 py-1.5 text-sm w-40 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          )}
        </div>
      </div>

      {/* Board */}
      <div className="flex-1 overflow-x-auto overflow-y-auto px-6 py-5">
        {loading && !activePipeline ? (
          /* Skeleton */
          <div className="flex gap-4">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="w-64 flex-shrink-0 space-y-2">
                <div className="h-5 bg-gray-200 rounded animate-pulse w-28 mb-3" />
                {[...Array(3)].map((_, j) => (
                  <div key={j} className="h-24 bg-gray-200 rounded-lg animate-pulse" />
                ))}
              </div>
            ))}
          </div>
        ) : !activePipeline ? (
          <div className="flex items-center justify-center h-48">
            <p className="text-sm text-gray-400">No pipeline found.</p>
          </div>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
          >
            <div className="flex gap-4 items-start min-w-max pb-4">
              {activePipeline.stages.map((stage) => (
                <DroppableColumn
                  key={stage.id}
                  stage={stage}
                  deals={dealsByStage.get(stage.id) ?? []}
                  onCardClick={(id) => setOpenDealId(id)}
                  onAddDeal={(stageId, stageName) => setQuickAdd({ stageId, stageName })}
                />
              ))}
            </div>

            {/* Drag ghost */}
            <DragOverlay dropAnimation={null}>
              {activeDeal && (
                <div className="w-64 rotate-2 shadow-2xl opacity-90 pointer-events-none">
                  <DealCard deal={activeDeal} onClick={() => {}} />
                </div>
              )}
            </DragOverlay>
          </DndContext>
        )}
      </div>

      {/* Deal detail slide-out */}
      {openDealId && (
        <DealDetailPanel
          dealId={openDealId}
          onClose={() => setOpenDealId(null)}
          onUpdate={fetchDeals}
        />
      )}

      {/* Quick-add modal */}
      {quickAdd && (
        <QuickAddDealModal
          stageId={quickAdd.stageId}
          stageName={quickAdd.stageName}
          onClose={() => setQuickAdd(null)}
          onCreated={() => { setQuickAdd(null); fetchDeals() }}
        />
      )}
    </div>
  )
}
