import { prisma, Prisma } from '@salesflow/db'
import type { ActivityType, ActivityDirection, RelatedType } from '@salesflow/db'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CreateActivityInput {
  type:        ActivityType
  relatedId:   string
  relatedType: RelatedType
  direction?:  ActivityDirection | null
  body?:       string | null
  /** Type-specific fields — stored in the metadata JSON column */
  subject?:     string | null
  duration?:    number | null          // minutes (CALL)
  callOutcome?: string | null          // CONNECTED | NO_ANSWER | VOICEMAIL (CALL)
  attendees?:   string[] | null        // MEETING
  location?:    string | null          // MEETING
  outcome?:     string | null          // MEETING
}

export interface UpdateActivityInput {
  direction?:   ActivityDirection | null
  body?:        string | null
  subject?:     string | null
  duration?:    number | null
  callOutcome?: string | null
  attendees?:   string[] | null
  location?:    string | null
  outcome?:     string | null
}

export interface ListActivitiesParams {
  relatedId?:   string
  relatedType?: RelatedType
  type?:        ActivityType
  userId?:      string
  dateFrom?:    string
  dateTo?:      string
  page?:        number
  limit?:       number
}

// ---------------------------------------------------------------------------
// Select shape (reused everywhere)
// ---------------------------------------------------------------------------

const ACTIVITY_SELECT = {
  id:          true,
  type:        true,
  direction:   true,
  body:        true,
  metadata:    true,
  relatedId:   true,
  relatedType: true,
  userId:      true,
  createdAt:   true,
  updatedAt:   true,
  user: {
    select: { id: true, firstName: true, lastName: true },
  },
} satisfies Prisma.ActivitySelect

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function serviceError(statusCode: number, message: string): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number }
  err.statusCode = statusCode
  return err
}

/** Pack type-specific fields into the metadata JSON object */
function buildMetadata(input: Omit<CreateActivityInput | UpdateActivityInput, 'type' | 'relatedId' | 'relatedType' | 'direction' | 'body'>) {
  const m: Record<string, unknown> = {}
  if (input.subject     !== undefined) m.subject     = input.subject
  if (input.duration    !== undefined) m.duration    = input.duration
  if (input.callOutcome !== undefined) m.callOutcome = input.callOutcome
  if (input.attendees   !== undefined) m.attendees   = input.attendees
  if (input.location    !== undefined) m.location    = input.location
  if (input.outcome     !== undefined) m.outcome     = input.outcome
  return Object.keys(m).length > 0 ? m : undefined
}

// ---------------------------------------------------------------------------
// getActivityRef — lightweight lookup used by routes for scoring triggers
// ---------------------------------------------------------------------------

export async function getActivityRef(id: string) {
  return prisma.activity.findFirst({
    where:  { id, deletedAt: null },
    select: { relatedId: true, relatedType: true },
  })
}

// ---------------------------------------------------------------------------
// listActivities
// ---------------------------------------------------------------------------

export async function listActivities(params: ListActivitiesParams) {
  const {
    relatedId, relatedType, type, userId,
    dateFrom, dateTo,
    page  = 1,
    limit = 50,
  } = params

  const where: Prisma.ActivityWhereInput = {
    deletedAt: null,
    ...(relatedId   && { relatedId }),
    ...(relatedType && { relatedType }),
    ...(type        && { type }),
    ...(userId      && { userId }),
    ...((dateFrom || dateTo) && {
      createdAt: {
        ...(dateFrom && { gte: new Date(dateFrom) }),
        ...(dateTo   && { lte: new Date(dateTo)   }),
      },
    }),
  }

  const [activities, total] = await Promise.all([
    prisma.activity.findMany({
      where,
      select:  ACTIVITY_SELECT,
      orderBy: { createdAt: 'desc' },
      skip:    (page - 1) * limit,
      take:    limit,
    }),
    prisma.activity.count({ where }),
  ])

  return { activities, total, page, limit }
}

// ---------------------------------------------------------------------------
// createActivity
// ---------------------------------------------------------------------------

export async function createActivity(input: CreateActivityInput, userId: string) {
  const meta = buildMetadata(input)

  const activity = await prisma.activity.create({
    data: {
      type:        input.type,
      relatedId:   input.relatedId,
      relatedType: input.relatedType,
      direction:   input.direction ?? null,
      body:        input.body      ?? null,
      userId,
      ...(meta !== undefined && { metadata: meta as Prisma.InputJsonValue }),
    },
    select: ACTIVITY_SELECT,
  })

  return activity
}

// ---------------------------------------------------------------------------
// updateActivity
// ---------------------------------------------------------------------------

export async function updateActivity(
  id: string,
  input: UpdateActivityInput,
  requestingUser: { id: string; role: string },
) {
  const existing = await prisma.activity.findFirst({
    where: { id, deletedAt: null },
    select: { id: true, userId: true },
  })
  if (!existing) throw serviceError(404, 'Activity not found')

  // REPs can only edit their own activities; MANAGER/ADMIN can edit all
  if (
    requestingUser.role === 'REP' &&
    existing.userId !== requestingUser.id
  ) {
    throw serviceError(403, 'Forbidden: you can only edit your own activities')
  }

  // Build metadata patch — merge with existing metadata if any
  const metaPatch = buildMetadata(input)
  let metaData: Prisma.InputJsonValue | undefined = undefined
  if (metaPatch !== undefined) {
    const cur = await prisma.activity.findUnique({
      where: { id },
      select: { metadata: true },
    })
    const existing_meta = (cur?.metadata ?? {}) as Record<string, unknown>
    metaData = { ...existing_meta, ...metaPatch } as Prisma.InputJsonValue
  }

  const updated = await prisma.activity.update({
    where: { id },
    data: {
      ...(input.direction !== undefined && { direction: input.direction }),
      ...(input.body      !== undefined && { body: input.body }),
      ...(metaData        !== undefined && { metadata: metaData }),
    },
    select: ACTIVITY_SELECT,
  })

  return updated
}

// ---------------------------------------------------------------------------
// softDeleteActivity
// ---------------------------------------------------------------------------

export async function softDeleteActivity(
  id: string,
  requestingUser: { id: string; role: string },
) {
  const existing = await prisma.activity.findFirst({
    where: { id, deletedAt: null },
    select: { id: true, userId: true },
  })
  if (!existing) throw serviceError(404, 'Activity not found')

  // REPs can only delete their own; MANAGER/ADMIN unrestricted
  if (
    requestingUser.role === 'REP' &&
    existing.userId !== requestingUser.id
  ) {
    throw serviceError(403, 'Forbidden: you can only delete your own activities')
  }

  await prisma.activity.update({
    where: { id },
    data:  { deletedAt: new Date() },
  })
}
