import { prisma, Prisma } from '@salesflow/db'
import { getRedis } from '../../lib/redis.js'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const CLOSED_WON_NAMES  = new Set(['Closed Won', 'Won', 'Closed-Won'])
const CACHE_TTL_SECONDS = 300   // 5 minutes
const STALLED_DAYS      = 14

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type DashboardRange = 'thisWeek' | 'thisMonth' | 'last30' | 'thisQuarter' | 'custom'

export interface DashboardParams {
  userId:     string
  role:       string
  range:      DashboardRange
  startDate?: string
  endDate?:   string
}

interface StalledDealRow {
  id:               string
  name:             string
  ownerName:        string | null
  stageName:        string | null
  lastActivityDays: number
}

// ---------------------------------------------------------------------------
// Date range helper
// ---------------------------------------------------------------------------

function getDateRange(
  range:      DashboardRange,
  startDate?: string,
  endDate?:   string,
): { start: Date; end: Date } {
  const now = new Date()

  if (range === 'custom' && startDate && endDate) {
    return { start: new Date(startDate), end: new Date(endDate) }
  }

  if (range === 'thisWeek') {
    const start = new Date(now)
    const day   = start.getDay()               // 0 = Sun
    start.setDate(start.getDate() + (day === 0 ? -6 : 1 - day))  // back to Monday
    start.setHours(0, 0, 0, 0)
    return { start, end: now }
  }

  if (range === 'thisMonth') {
    return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: now }
  }

  if (range === 'thisQuarter') {
    const qStartMonth = Math.floor(now.getMonth() / 3) * 3
    return { start: new Date(now.getFullYear(), qStartMonth, 1), end: now }
  }

  // default: last30
  const start = new Date(now)
  start.setDate(start.getDate() - 30)
  return { start, end: now }
}

// ---------------------------------------------------------------------------
// Resolve entity display names (bulk, inside transaction)
// ---------------------------------------------------------------------------

interface EntityRef { relatedId: string; relatedType: string }

async function resolveEntityNames(
  tx:    Prisma.TransactionClient,
  items: EntityRef[],
): Promise<Map<string, string>> {
  const leadIds    = items.filter((i) => i.relatedType === 'LEAD'   ).map((i) => i.relatedId)
  const dealIds    = items.filter((i) => i.relatedType === 'DEAL'   ).map((i) => i.relatedId)
  const contactIds = items.filter((i) => i.relatedType === 'CONTACT').map((i) => i.relatedId)
  const accountIds = items.filter((i) => i.relatedType === 'ACCOUNT').map((i) => i.relatedId)

  const [leads, deals, contacts, accounts] = await Promise.all([
    leadIds.length    ? tx.lead.findMany({    where: { id: { in: leadIds    } }, select: { id: true, firstName: true, lastName: true } }) : [],
    dealIds.length    ? tx.deal.findMany({    where: { id: { in: dealIds    } }, select: { id: true, title: true } }) : [],
    contactIds.length ? tx.contact.findMany({ where: { id: { in: contactIds } }, select: { id: true, firstName: true, lastName: true } }) : [],
    accountIds.length ? tx.account.findMany({ where: { id: { in: accountIds } }, select: { id: true, name: true } }) : [],
  ])

  const map = new Map<string, string>()
  for (const l of leads)    map.set(l.id, `${l.firstName} ${l.lastName}`)
  for (const d of deals)    map.set(d.id, d.title)
  for (const c of contacts) map.set(c.id, `${c.firstName} ${c.lastName}`)
  for (const a of accounts) map.set(a.id, a.name)
  return map
}

// ---------------------------------------------------------------------------
// getDashboardSummary
// ---------------------------------------------------------------------------

export async function getDashboardSummary(params: DashboardParams) {
  const { userId, role, range, startDate, endDate } = params
  const isManager = role === 'ADMIN' || role === 'MANAGER'

  // ── Redis cache check ─────────────────────────────────────────────────────
  const cacheKey = `dashboard:${userId}:${range}:${startDate ?? ''}:${endDate ?? ''}`
  const redis = getRedis()
  try {
    const cached = await redis.get(cacheKey)
    if (cached) return JSON.parse(cached) as object
  } catch {
    // Redis unavailable — skip cache
  }

  const { start, end } = getDateRange(range, startDate, endDate)

  // Role-based scoping helpers
  const dealOwnerScope   = role === 'REP' ? { ownerId:      userId } : {}
  const leadAssignScope  = role === 'REP' ? { assignedToId: userId } : {}

  // ── Single transaction ────────────────────────────────────────────────────
  const summary = await prisma.$transaction(async (tx) => {

    // ── 1. KPIs ──────────────────────────────────────────────────────────────
    const [newLeadsCount, closedDeals] = await Promise.all([
      tx.lead.count({
        where: { deletedAt: null, createdAt: { gte: start, lte: end }, ...leadAssignScope },
      }),
      tx.deal.findMany({
        where: {
          deletedAt: null,
          closedAt:  { gte: start, lte: end },
          ...dealOwnerScope,
        },
        select: { value: true, stage: { select: { name: true } } },
      }),
    ])

    const wonDeals  = closedDeals.filter((d) =>  CLOSED_WON_NAMES.has(d.stage?.name ?? ''))
    const lostDeals = closedDeals.filter((d) => !CLOSED_WON_NAMES.has(d.stage?.name ?? '') && d.stage != null)
    const revenueMTD   = wonDeals.reduce((s, d) => s + Number(d.value), 0)
    const winRateDenom = wonDeals.length + lostDeals.length
    const winRate      = winRateDenom > 0 ? Math.round((wonDeals.length / winRateDenom) * 100) / 100 : 0

    const kpis = {
      newLeadsCount,
      dealsClosedCount: closedDeals.length,
      revenueMTD,
      winRate,
    }

    // ── 2. Pipeline Funnel (current active deals, no date filter) ────────────
    const [stageGroups, allStages] = await Promise.all([
      tx.deal.groupBy({
        by:    ['stageId'],
        where: { deletedAt: null, closedAt: null, stageId: { not: null }, ...dealOwnerScope },
        _count: { id: true },
        _sum:   { value: true },
      }),
      tx.stage.findMany({
        select:  { id: true, name: true, color: true, order: true },
        orderBy: { order: 'asc' },
      }),
    ])

    const sgMap = new Map(stageGroups.map((g) => [g.stageId, g]))
    const pipelineFunnel = allStages
      .map((s) => {
        const g = sgMap.get(s.id)
        return {
          stageId:    s.id,
          stageName:  s.name,
          dealCount:  g?._count.id         ?? 0,
          totalValue: Number(g?._sum.value ?? 0),
          color:      s.color              ?? null,
        }
      })
      .filter((s) => s.dealCount > 0)

    // ── 3. Activity Feed (last 20) ────────────────────────────────────────────
    const rawActivities = await tx.activity.findMany({
      where:   { deletedAt: null, ...(role === 'REP' && { userId }) },
      orderBy: { createdAt: 'desc' },
      take:    20,
      select: {
        id:          true,
        type:        true,
        body:        true,
        relatedId:   true,
        relatedType: true,
        createdAt:   true,
        userId:      true,
        user:        { select: { id: true, firstName: true, lastName: true } },
      },
    })

    const actNameMap = await resolveEntityNames(
      tx,
      rawActivities.map((a) => ({ relatedId: a.relatedId, relatedType: a.relatedType })),
    )

    const activityFeed = rawActivities.map((a) => ({
      id:          a.id,
      type:        a.type,
      userId:      a.userId,
      userName:    a.user ? `${a.user.firstName} ${a.user.lastName}` : null,
      subject:     a.body ? a.body.slice(0, 100) : null,
      relatedName: actNameMap.get(a.relatedId) ?? null,
      createdAt:   a.createdAt,
    }))

    // ── 4. Hot Leads (top 5 by score) ─────────────────────────────────────────
    const hotLeadsRaw = await tx.lead.findMany({
      where:   { deletedAt: null, score: { gt: 0 }, ...leadAssignScope },
      orderBy: { score: 'desc' },
      take:    5,
      select: {
        id:         true,
        firstName:  true,
        lastName:   true,
        company:    true,
        score:      true,
        assignedTo: { select: { id: true, firstName: true, lastName: true } },
      },
    })

    // Last activity per hot lead
    const hotLeadIds = hotLeadsRaw.map((l) => l.id)
    const lastActRows = hotLeadIds.length
      ? await tx.activity.findMany({
          where:   { relatedId: { in: hotLeadIds }, relatedType: 'LEAD', deletedAt: null },
          orderBy: { createdAt: 'desc' },
          select:  { relatedId: true, createdAt: true },
        })
      : []

    const lastActMap = new Map<string, Date>()
    for (const a of lastActRows) {
      if (!lastActMap.has(a.relatedId)) lastActMap.set(a.relatedId, a.createdAt)
    }

    const hotLeads = hotLeadsRaw.map((l) => ({
      id:           l.id,
      name:         `${l.firstName} ${l.lastName}`,
      company:      l.company  ?? null,
      score:        l.score,
      assignedTo:   l.assignedTo ? `${l.assignedTo.firstName} ${l.assignedTo.lastName}` : null,
      lastActivity: lastActMap.get(l.id) ?? null,
    }))

    // ── 5. My Tasks Today ─────────────────────────────────────────────────────
    const todayStart = new Date(); todayStart.setHours(0,  0,  0,   0)
    const todayEnd   = new Date(); todayEnd.setHours(23, 59, 59, 999)

    const myTasksRaw = await tx.task.findMany({
      where: {
        deletedAt:  null,
        assigneeId: userId,
        dueAt:      { gte: todayStart, lte: todayEnd },
        status:     { notIn: ['DONE', 'CANCELLED'] },
      },
      select: {
        id:          true,
        title:       true,
        priority:    true,
        relatedId:   true,
        relatedType: true,
        dueAt:       true,
      },
    })

    const taskRefs = myTasksRaw.filter((t) => t.relatedId && t.relatedType)
      .map((t) => ({ relatedId: t.relatedId!, relatedType: t.relatedType! }))
    const taskNameMap = taskRefs.length
      ? await resolveEntityNames(tx, taskRefs)
      : new Map<string, string>()

    const myTasksToday = myTasksRaw.map((t) => ({
      id:          t.id,
      title:       t.title,
      priority:    t.priority,
      relatedType: t.relatedType ?? null,
      relatedName: t.relatedId ? (taskNameMap.get(t.relatedId) ?? null) : null,
      dueDate:     t.dueAt,
    }))

    // ── 6. Rep Leaderboard (manager only) ─────────────────────────────────────
    let repLeaderboard: {
      userId:           string
      name:             string
      activitiesCount:  number
      dealsClosedCount: number
      valueWon:         number
    }[] = []

    if (isManager) {
      const [allReps, actGroups, allClosedDeals] = await Promise.all([
        tx.user.findMany({
          where:   { deletedAt: null, role: { in: ['REP', 'MANAGER'] } },
          select:  { id: true, firstName: true, lastName: true },
          orderBy: { firstName: 'asc' },
        }),
        tx.activity.groupBy({
          by:    ['userId'],
          where: {
            deletedAt: null,
            createdAt: { gte: start, lte: end },
            userId:    { not: null },
          },
          _count: { id: true },
        }),
        tx.deal.findMany({
          where: { deletedAt: null, closedAt: { gte: start, lte: end } },
          select: { ownerId: true, value: true, stage: { select: { name: true } } },
        }),
      ])

      const actCountMap = new Map(actGroups.map((g) => [g.userId, g._count.id]))

      repLeaderboard = allReps
        .map((u) => {
          const userDeals = allClosedDeals.filter((d) => d.ownerId === u.id)
          const userWon   = userDeals.filter((d) => CLOSED_WON_NAMES.has(d.stage?.name ?? ''))
          return {
            userId:           u.id,
            name:             `${u.firstName} ${u.lastName}`,
            activitiesCount:  actCountMap.get(u.id) ?? 0,
            dealsClosedCount: userDeals.length,
            valueWon:         userWon.reduce((s, d) => s + Number(d.value), 0),
          }
        })
        .sort((a, b) => b.valueWon - a.valueWon)
    }

    // ── 7. Stalled Deals — no activity in 14+ days (manager only) ─────────────
    let stalledDeals: StalledDealRow[] = []

    if (isManager) {
      stalledDeals = await tx.$queryRaw<StalledDealRow[]>`
        SELECT
          d.id,
          d.title                                                     AS name,
          CONCAT(u."firstName", ' ', u."lastName")                    AS "ownerName",
          s.name                                                      AS "stageName",
          FLOOR(
            EXTRACT(EPOCH FROM (
              NOW() - COALESCE(MAX(a."createdAt"), d."createdAt")
            )) / 86400
          )::int                                                      AS "lastActivityDays"
        FROM   "Deal"     d
        LEFT   JOIN "User"     u ON d."ownerId"   = u.id
        LEFT   JOIN "Stage"    s ON d."stageId"   = s.id
        LEFT   JOIN "Activity" a
               ON  a."relatedId"   = d.id
               AND a."relatedType" = 'DEAL'
               AND a."deletedAt"   IS NULL
        WHERE  d."deletedAt" IS NULL
          AND  d."closedAt"  IS NULL
        GROUP  BY d.id, d.title, u."firstName", u."lastName", s.name, d."createdAt"
        HAVING COALESCE(MAX(a."createdAt"), d."createdAt")
                 < NOW() - (${STALLED_DAYS} || ' days')::interval
        ORDER  BY "lastActivityDays" DESC
        LIMIT  10
      `
    }

    return {
      kpis,
      pipelineFunnel,
      activityFeed,
      hotLeads,
      myTasksToday,
      repLeaderboard,
      stalledDeals,
    }
  })

  // ── Cache in Redis ─────────────────────────────────────────────────────────
  try {
    await redis.set(cacheKey, JSON.stringify(summary), 'EX', CACHE_TTL_SECONDS)
  } catch {
    // Redis unavailable — proceed without caching
  }

  return summary
}
