import { prisma, Prisma } from '@salesflow/db'
import type { LeadStatus, LeadSource } from '@salesflow/db'
import { scoreToTemperature } from '@salesflow/shared'
import type { CreateLeadInput, UpdateLeadInput } from '@salesflow/shared'
import { z } from 'zod'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function withTemperature<T extends { score: number }>(lead: T) {
  return { ...lead, temperature: scoreToTemperature(lead.score) }
}

function serviceError(statusCode: number, message: string) {
  const err = new Error(message) as Error & { statusCode: number }
  err.statusCode = statusCode
  return err
}

// ---------------------------------------------------------------------------
// Round-robin assignee
// ---------------------------------------------------------------------------

export async function getRoundRobinAssignee(): Promise<string | null> {
  const reps = await prisma.user.findMany({
    where: { role: 'REP', isActive: true, deletedAt: null },
    select: {
      id: true,
      _count: { select: { assignedLeads: { where: { deletedAt: null } } } },
    },
    orderBy: { assignedLeads: { _count: 'asc' } },
    take: 1,
  })
  return reps[0]?.id ?? null
}

// ---------------------------------------------------------------------------
// List leads
// ---------------------------------------------------------------------------

export interface ListLeadsParams {
  userId: string
  role: string
  page?: number
  limit?: number
  sort?: string
  order?: 'asc' | 'desc'
  status?: string
  source?: string
  assignedToId?: string
  scoreMin?: number
  scoreMax?: number
  search?: string
}

export async function listLeads(params: ListLeadsParams) {
  const {
    userId,
    role,
    page = 1,
    limit = 20,
    sort = 'createdAt',
    order = 'desc',
    status,
    source,
    scoreMin,
    scoreMax,
    search,
  } = params

  // REPs see only their own leads; others respect the optional filter param
  const scopedAssignedToId =
    role === 'REP' ? userId : (params.assignedToId ?? undefined)

  const scoreFilter: Prisma.IntFilter = {}
  if (scoreMin !== undefined) scoreFilter.gte = scoreMin
  if (scoreMax !== undefined) scoreFilter.lte = scoreMax

  const where: Prisma.LeadWhereInput = {
    deletedAt: null,
    ...(scopedAssignedToId && { assignedToId: scopedAssignedToId }),
    ...(status && { status: status as LeadStatus }),
    ...(source && { source: source as LeadSource }),
    ...(Object.keys(scoreFilter).length > 0 && { score: scoreFilter }),
    ...(search && {
      OR: [
        { firstName: { contains: search, mode: Prisma.QueryMode.insensitive } },
        { lastName: { contains: search, mode: Prisma.QueryMode.insensitive } },
        { email: { contains: search, mode: Prisma.QueryMode.insensitive } },
        { company: { contains: search, mode: Prisma.QueryMode.insensitive } },
      ],
    }),
  }

  const skip = (page - 1) * limit
  const [leads, total] = await Promise.all([
    prisma.lead.findMany({ where, skip, take: limit, orderBy: { [sort]: order } }),
    prisma.lead.count({ where }),
  ])

  return {
    leads: leads.map(withTemperature),
    meta: { total, page, limit, pages: Math.ceil(total / limit) },
  }
}

// ---------------------------------------------------------------------------
// Create lead
// ---------------------------------------------------------------------------

export async function createLead(
  data: CreateLeadInput & { assignedToId?: string | null },
  requestingUserId: string,
) {
  const { customFields, assignedToId, ...rest } = data

  const duplicate = await prisma.lead.findFirst({
    where: { email: data.email, deletedAt: null },
    select: { id: true },
  })

  const finalAssignedToId =
    assignedToId ?? (await getRoundRobinAssignee()) ?? requestingUserId

  const lead = await prisma.lead.create({
    data: {
      ...rest,
      ...(customFields !== undefined && {
        customFields: customFields as Prisma.InputJsonValue,
      }),
      assignedToId: finalAssignedToId,
    },
  })

  return {
    lead: withTemperature(lead),
    ...(duplicate && {
      warning: `Lead with email "${data.email}" already exists (id: ${duplicate.id})`,
    }),
  }
}

// ---------------------------------------------------------------------------
// Get lead by ID
// ---------------------------------------------------------------------------

export async function getLeadById(id: string) {
  const lead = await prisma.lead.findFirst({
    where: { id, deletedAt: null },
    include: { contact: true, account: true },
  })
  if (!lead) throw serviceError(404, 'Lead not found')

  const activities = await prisma.activity.findMany({
    where: { relatedId: id, relatedType: 'LEAD' },
    orderBy: { createdAt: 'desc' },
    take: 10,
  })

  return { ...withTemperature(lead), activities }
}

// ---------------------------------------------------------------------------
// Update lead
// ---------------------------------------------------------------------------

export async function updateLead(
  id: string,
  data: UpdateLeadInput,
  requestingUser: { sub: string; role: string },
) {
  const existing = await prisma.lead.findFirst({ where: { id, deletedAt: null } })
  if (!existing) throw serviceError(404, 'Lead not found')

  if (
    requestingUser.role === 'REP' &&
    existing.assignedToId !== requestingUser.sub
  ) {
    throw serviceError(403, 'Forbidden: you can only edit your own leads')
  }

  const { customFields: updCf, assignedToId, ...updateRest } = data
  const updateData: Prisma.LeadUncheckedUpdateInput = {
    ...updateRest,
    ...(updCf !== undefined && { customFields: updCf as Prisma.InputJsonValue }),
    ...(assignedToId !== undefined && { assignedToId }),
  }

  const lead = await prisma.lead.update({ where: { id }, data: updateData })
  return withTemperature(lead)
}

// ---------------------------------------------------------------------------
// Override lead score (manual)
// ---------------------------------------------------------------------------

export async function overrideLeadScore(
  id:     string,
  score:  number,
  reason: string | undefined,
  userId: string,
) {
  const existing = await prisma.lead.findFirst({
    where:  { id, deletedAt: null },
    select: { id: true, score: true },
  })
  if (!existing) throw serviceError(404, 'Lead not found')

  await prisma.$transaction([
    prisma.lead.update({ where: { id }, data: { score } }),
    prisma.activity.create({
      data: {
        type:        'SCORE_CHANGE',
        relatedId:   id,
        relatedType: 'LEAD',
        userId,
        body:        reason ?? null,
        metadata:    { manualOverride: true, oldScore: existing.score, newScore: score },
      },
    }),
  ])

  const updated = await prisma.lead.findUnique({ where: { id } })
  return withTemperature(updated!)
}

// ---------------------------------------------------------------------------
// Soft delete
// ---------------------------------------------------------------------------

export async function softDeleteLead(
  id: string,
  requestingUser: { sub: string; role: string },
) {
  const existing = await prisma.lead.findFirst({ where: { id, deletedAt: null } })
  if (!existing) throw serviceError(404, 'Lead not found')

  if (
    requestingUser.role === 'REP' &&
    existing.assignedToId !== requestingUser.sub
  ) {
    throw serviceError(403, 'Forbidden: you can only delete your own leads')
  }

  await prisma.lead.update({ where: { id }, data: { deletedAt: new Date() } })
}

// ---------------------------------------------------------------------------
// CSV helpers
// ---------------------------------------------------------------------------

function parseCSV(text: string): Record<string, string>[] {
  const lines = text.trim().split(/\r?\n/)
  if (lines.length < 2) return []

  const headers = lines[0]
    .split(',')
    .map((h) => h.trim().replace(/^"|"$/g, '').toLowerCase())

  return lines
    .slice(1)
    .filter((line) => line.trim())
    .map((line) => {
      const values: string[] = []
      let current = ''
      let inQuotes = false
      for (const ch of line) {
        if (ch === '"') {
          inQuotes = !inQuotes
        } else if (ch === ',' && !inQuotes) {
          values.push(current.trim())
          current = ''
        } else {
          current += ch
        }
      }
      values.push(current.trim())
      return Object.fromEntries(headers.map((h, i) => [h, values[i] ?? '']))
    })
}

const ALLOWED_LEAD_FIELDS = new Set([
  'firstName',
  'lastName',
  'email',
  'phone',
  'company',
  'jobTitle',
  'source',
  'status',
  'score',
])

const ImportRowSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  email: z.string().email(),
  phone: z.string().max(30).optional(),
  company: z.string().max(200).optional(),
  jobTitle: z.string().max(200).optional(),
  source: z
    .enum([
      'WEBSITE',
      'COLD_OUTREACH',
      'REFERRAL',
      'SOCIAL_MEDIA',
      'EVENT',
      'PAID_AD',
      'PARTNER',
      'OTHER',
    ])
    .optional(),
  status: z
    .enum(['NEW', 'CONTACTED', 'QUALIFIED', 'UNQUALIFIED', 'CONVERTED'])
    .optional(),
  score: z.coerce.number().int().min(0).max(100).optional(),
})

// ---------------------------------------------------------------------------
// Import leads
// ---------------------------------------------------------------------------

export interface ImportLeadsParams {
  csvText: string
  columnMapping: Record<string, string> // { csv_col: prisma_field }
  strategy: 'skip' | 'overwrite' | 'create_new'
  assignedToId: string
}

export interface ImportLeadsResult {
  imported: number
  skipped: number
  errors: { row: number; reason: string }[]
}

export async function importLeads(params: ImportLeadsParams): Promise<ImportLeadsResult> {
  const { csvText, columnMapping, strategy, assignedToId } = params

  const rawRows = parseCSV(csvText)
  if (rawRows.length === 0) throw serviceError(400, 'No data rows found in CSV')

  let imported = 0
  let skipped = 0
  const errors: { row: number; reason: string }[] = []

  for (let i = 0; i < rawRows.length; i++) {
    const rowNum = i + 2 // 1-based index + header row

    // Apply column mapping (only allowed prisma field names pass through)
    const mapped: Record<string, string> = {}
    for (const [csvCol, value] of Object.entries(rawRows[i])) {
      const prismaField = columnMapping[csvCol] ?? csvCol
      if (ALLOWED_LEAD_FIELDS.has(prismaField)) {
        mapped[prismaField] = value
      }
    }

    const parsed = ImportRowSchema.safeParse(mapped)
    if (!parsed.success) {
      errors.push({
        row: rowNum,
        reason: parsed.error.errors[0]?.message ?? 'Validation error',
      })
      skipped++
      continue
    }

    const { status, score, ...createData } = parsed.data

    try {
      const outcome = await prisma.$transaction(async (tx) => {
        const existing = await tx.lead.findFirst({
          where: { email: parsed.data.email, deletedAt: null },
          select: { id: true },
        })

        if (existing) {
          if (strategy === 'skip') return 'skipped' as const

          if (strategy === 'overwrite') {
            await tx.lead.update({
              where: { id: existing.id },
              data: {
                ...createData,
                ...(status && { status }),
                ...(score !== undefined && { score }),
              },
            })
            return 'imported' as const
          }
          // strategy === 'create_new': fall through to create below
        }

        await tx.lead.create({
          data: {
            ...createData,
            ...(status && { status }),
            ...(score !== undefined && { score }),
            assignedToId,
          },
        })
        return 'imported' as const
      })

      if (outcome === 'imported') imported++
      else skipped++
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Database error'
      errors.push({ row: rowNum, reason: msg })
      skipped++
    }
  }

  return { imported, skipped, errors }
}
