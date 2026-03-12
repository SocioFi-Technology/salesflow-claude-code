import { prisma, Prisma } from '@salesflow/db'

// ---------------------------------------------------------------------------
// Error helper
// ---------------------------------------------------------------------------

function serviceError(statusCode: number, message: string) {
  const err = new Error(message) as Error & { statusCode: number }
  err.statusCode = statusCode
  return err
}

// ---------------------------------------------------------------------------
// Shared select
// ---------------------------------------------------------------------------

const DEAL_SELECT = {
  id:                true,
  title:             true,
  value:             true,
  currency:          true,
  probability:       true,
  expectedCloseDate: true,
  closedAt:          true,
  stageEnteredAt:    true,
  createdAt:         true,
  updatedAt:         true,
  contact: {
    select: { id: true, firstName: true, lastName: true },
  },
  account: {
    select: { id: true, name: true },
  },
  stage: {
    select: { id: true, name: true, probability: true, color: true },
  },
  pipeline: {
    select: { id: true, name: true },
  },
  owner: {
    select: { id: true, firstName: true, lastName: true },
  },
} satisfies Prisma.DealSelect

// ---------------------------------------------------------------------------
// listDeals
// ---------------------------------------------------------------------------

export interface ListDealsParams {
  page?:       number
  limit?:      number
  sort?:       string
  order?:      'asc' | 'desc'
  search?:     string
  stageId?:    string
  pipelineId?: string
  ownerId?:    string
  minValue?:   number
  maxValue?:   number
}

export async function listDeals(
  params: ListDealsParams,
  userRole: string,
  userId:   string,
) {
  const {
    page      = 1,
    limit     = 20,
    sort      = 'createdAt',
    order     = 'desc',
    search,
    stageId,
    pipelineId,
    ownerId,
    minValue,
    maxValue,
  } = params

  const where: Prisma.DealWhereInput = {
    deletedAt: null,
    // Reps only see their own deals
    ...(userRole === 'REP' && { ownerId: userId }),
    ...(stageId    && { stageId }),
    ...(pipelineId && { pipelineId }),
    ...(ownerId    && userRole !== 'REP' && { ownerId }),
    ...(minValue !== undefined || maxValue !== undefined
      ? {
          value: {
            ...(minValue !== undefined && { gte: minValue }),
            ...(maxValue !== undefined && { lte: maxValue }),
          },
        }
      : {}),
    ...(search && {
      OR: [
        { title:   { contains: search, mode: Prisma.QueryMode.insensitive } },
        { contact: { firstName: { contains: search, mode: Prisma.QueryMode.insensitive } } },
        { contact: { lastName:  { contains: search, mode: Prisma.QueryMode.insensitive } } },
        { account: { name:      { contains: search, mode: Prisma.QueryMode.insensitive } } },
      ],
    }),
  }

  const allowedSorts = new Set(['createdAt', 'updatedAt', 'value', 'title', 'stageEnteredAt'])
  const safeSortField = allowedSorts.has(sort) ? sort : 'createdAt'
  const skip = (page - 1) * limit

  const [deals, total] = await Promise.all([
    prisma.deal.findMany({
      where,
      skip,
      take:    limit,
      orderBy: { [safeSortField]: order },
      select:  DEAL_SELECT,
    }),
    prisma.deal.count({ where }),
  ])

  return {
    deals,
    meta: { total, page, limit, pages: Math.ceil(total / limit) },
  }
}

// ---------------------------------------------------------------------------
// createDeal
// ---------------------------------------------------------------------------

export async function createDeal(
  data: {
    title:             string
    value?:            number
    currency?:         string
    probability?:      number
    contactId:         string
    leadId?:           string | null
    accountId?:        string | null
    pipelineId?:       string | null
    stageId?:          string | null
    ownerId?:          string | null
    expectedCloseDate?: string | null
  },
  userId: string,
) {
  // Resolve pipelineId from stage if missing
  let resolvedPipelineId = data.pipelineId ?? null
  if (data.stageId && !resolvedPipelineId) {
    const stage = await prisma.stage.findUnique({
      where:  { id: data.stageId },
      select: { pipelineId: true },
    })
    if (!stage) throw serviceError(400, 'Stage not found')
    resolvedPipelineId = stage.pipelineId
  }

  const deal = await prisma.deal.create({
    data: {
      title:             data.title,
      value:             data.value ?? 0,
      currency:          data.currency ?? 'USD',
      probability:       data.probability ?? 0,
      contactId:         data.contactId,
      leadId:            data.leadId    ?? null,
      accountId:         data.accountId ?? null,
      pipelineId:        resolvedPipelineId,
      stageId:           data.stageId   ?? null,
      ownerId:           data.ownerId   ?? userId,
      stageEnteredAt:    data.stageId ? new Date() : null,
      expectedCloseDate: data.expectedCloseDate ? new Date(data.expectedCloseDate) : null,
    },
    select: DEAL_SELECT,
  })

  return deal
}

// ---------------------------------------------------------------------------
// getDealById
// ---------------------------------------------------------------------------

export async function getDealById(id: string) {
  const deal = await prisma.deal.findFirst({
    where:  { id, deletedAt: null },
    select: {
      ...DEAL_SELECT,
      activities: {
        orderBy: { createdAt: 'desc' },
        take:    30,
        include: { user: { select: { id: true, firstName: true, lastName: true } } },
      },
    },
  })
  if (!deal) throw serviceError(404, 'Deal not found')
  return deal
}

// ---------------------------------------------------------------------------
// updateDeal
// ---------------------------------------------------------------------------

export async function updateDeal(
  id:     string,
  data:   Partial<{
    title:             string
    value:             number
    currency:          string
    probability:       number
    contactId:         string
    accountId:         string | null
    pipelineId:        string | null
    stageId:           string | null
    ownerId:           string | null
    expectedCloseDate: string | null
  }>,
) {
  const existing = await prisma.deal.findFirst({
    where:  { id, deletedAt: null },
    select: { id: true },
  })
  if (!existing) throw serviceError(404, 'Deal not found')

  const { expectedCloseDate, ...rest } = data
  const updateData: Prisma.DealUpdateInput = {
    ...rest,
    ...(expectedCloseDate !== undefined && {
      expectedCloseDate: expectedCloseDate ? new Date(expectedCloseDate) : null,
    }),
  }

  return prisma.deal.update({
    where:  { id },
    data:   updateData,
    select: DEAL_SELECT,
  })
}

// ---------------------------------------------------------------------------
// moveDealStage  (PATCH /deals/:id/stage)
// ---------------------------------------------------------------------------

const CLOSED_WON_NAMES  = new Set(['Closed Won',  'Won',  'Closed-Won'])
const CLOSED_LOST_NAMES = new Set(['Closed Lost', 'Lost', 'Closed-Lost'])

export async function moveDealStage(
  id:         string,
  newStageId: string,
  userId:     string,
) {
  // Load current deal + new stage details
  const [deal, newStage] = await Promise.all([
    prisma.deal.findFirst({
      where:  { id, deletedAt: null },
      select: {
        id:         true,
        leadId:     true,
        stage:      { select: { id: true, name: true } },
        pipelineId: true,
      },
    }),
    prisma.stage.findUnique({
      where:  { id: newStageId },
      select: { id: true, name: true, probability: true, pipelineId: true },
    }),
  ])

  if (!deal)     throw serviceError(404, 'Deal not found')
  if (!newStage) throw serviceError(400, 'Stage not found')

  const fromStageName = deal.stage?.name ?? null
  const toStageName   = newStage.name

  const isClosedWon  = CLOSED_WON_NAMES.has(toStageName)
  const isClosedLost = CLOSED_LOST_NAMES.has(toStageName)
  const closedAt     = isClosedWon || isClosedLost ? new Date() : null

  // Atomic: update deal + log activity
  await prisma.$transaction([
    prisma.deal.update({
      where: { id },
      data: {
        stageId:        newStageId,
        pipelineId:     newStage.pipelineId,
        probability:    newStage.probability,
        stageEnteredAt: new Date(),
        ...(closedAt && { closedAt }),
      },
    }),
    prisma.activity.create({
      data: {
        type:        'STATUS_CHANGE',
        relatedId:   id,
        relatedType: 'DEAL',
        userId,
        metadata: {
          fromStage: fromStageName,
          toStage:   toStageName,
        },
      },
    }),
  ])

  const updated = await prisma.deal.findUnique({
    where:  { id },
    select: DEAL_SELECT,
  })
  return { deal: updated, leadId: deal.leadId }
}

// ---------------------------------------------------------------------------
// softDeleteDeal
// ---------------------------------------------------------------------------

export async function softDeleteDeal(id: string) {
  const existing = await prisma.deal.findFirst({
    where:  { id, deletedAt: null },
    select: { id: true },
  })
  if (!existing) throw serviceError(404, 'Deal not found')
  await prisma.deal.update({ where: { id }, data: { deletedAt: new Date() } })
}
