import type { FastifyPluginAsync } from 'fastify'
import { prisma, Prisma } from '@salesflow/db'
import { CreateLeadSchema, UpdateLeadSchema, scoreToTemperature } from '@salesflow/shared'
import { requireAuth, requireRole } from '../plugins/authenticate.js'
import { z } from 'zod'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function withTemp<T extends { score: number }>(lead: T) {
  return { ...lead, temperature: scoreToTemperature(lead.score) }
}

const ListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sort: z
    .enum(['createdAt', 'updatedAt', 'score', 'firstName', 'lastName'])
    .default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
  status: z
    .enum(['NEW', 'CONTACTED', 'QUALIFIED', 'UNQUALIFIED', 'CONVERTED'])
    .optional(),
  source: z
    .enum(['WEBSITE', 'COLD_OUTREACH', 'REFERRAL', 'SOCIAL_MEDIA', 'EVENT', 'PAID_AD', 'PARTNER', 'OTHER'])
    .optional(),
  assignedToId: z.string().optional(),
  search: z.string().optional(),
})

// Normalise CSV header names to camelCase field names
const CSV_HEADER_MAP: Record<string, string> = {
  firstname: 'firstName',
  first_name: 'firstName',
  lastname: 'lastName',
  last_name: 'lastName',
  email: 'email',
  phone: 'phone',
  company: 'company',
  jobtitle: 'jobTitle',
  job_title: 'jobTitle',
  source: 'source',
  status: 'status',
  score: 'score',
}

// Simple CSV parser that handles double-quoted fields
function parseCSV(text: string): Record<string, string>[] {
  const lines = text.trim().split(/\r?\n/)
  if (lines.length < 2) return []

  const rawHeaders = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''))
  const headers = rawHeaders.map((h) => CSV_HEADER_MAP[h.toLowerCase()] ?? h.toLowerCase())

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

// Schema for a single CSV row (superset of CreateLeadSchema)
const CsvRowSchema = CreateLeadSchema.extend({
  status: z
    .enum(['NEW', 'CONTACTED', 'QUALIFIED', 'UNQUALIFIED', 'CONVERTED'])
    .optional(),
  score: z.coerce.number().int().min(0).max(100).optional(),
})

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export const leadRoutes: FastifyPluginAsync = async (app) => {
  // All lead routes require authentication
  app.addHook('preHandler', requireAuth)

  // ── GET /api/leads ────────────────────────────────────────────────────────
  app.get('/', async (request, reply) => {
    const q = ListQuerySchema.safeParse(request.query)
    if (!q.success) {
      return reply.code(400).send({ data: null, error: q.error.errors[0]?.message })
    }
    const { page, limit, sort, order, status, source, assignedToId, search } = q.data
    const skip = (page - 1) * limit

    const where: Prisma.LeadWhereInput = {
      deletedAt: null,
      ...(status && { status }),
      ...(source && { source }),
      ...(assignedToId && { assignedToId }),
      ...(search && {
        OR: [
          { firstName: { contains: search, mode: Prisma.QueryMode.insensitive } },
          { lastName: { contains: search, mode: Prisma.QueryMode.insensitive } },
          { email: { contains: search, mode: Prisma.QueryMode.insensitive } },
          { company: { contains: search, mode: Prisma.QueryMode.insensitive } },
        ],
      }),
    }

    const [leads, total] = await Promise.all([
      prisma.lead.findMany({ where, skip, take: limit, orderBy: { [sort]: order } }),
      prisma.lead.count({ where }),
    ])

    return {
      data: {
        leads: leads.map(withTemp),
        meta: { total, page, limit, pages: Math.ceil(total / limit) },
      },
      error: null,
    }
  })

  // ── POST /api/leads ───────────────────────────────────────────────────────
  app.post('/', async (request, reply) => {
    const result = CreateLeadSchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    const { customFields, ...rest } = result.data
    const lead = await prisma.lead.create({
      data: {
        ...rest,
        ...(customFields !== undefined && { customFields: customFields as Prisma.InputJsonValue }),
        assignedToId: request.user.sub,
      },
    })
    return reply.code(201).send({ data: withTemp(lead), error: null })
  })

  // ── POST /api/leads/import ────────────────────────────────────────────────
  // Accepts: Content-Type: text/csv with CSV text as the body.
  // Returns counts of created / skipped rows and per-row errors.
  app.addContentTypeParser('text/csv', { parseAs: 'string' }, (_req, body, done) => {
    done(null, body)
  })

  app.post(
    '/import',
    { preHandler: [requireRole(['ADMIN', 'MANAGER', 'REP'])] },
    async (request, reply) => {
      const raw = request.body as string
      if (!raw || typeof raw !== 'string') {
        return reply.code(400).send({ data: null, error: 'CSV body required' })
      }

      const rows = parseCSV(raw)
      if (rows.length === 0) {
        return reply.code(400).send({ data: null, error: 'No data rows found in CSV' })
      }

      let created = 0
      let skipped = 0
      const errors: { row: number; error: string }[] = []

      for (let i = 0; i < rows.length; i++) {
        const rowNum = i + 2 // 1-based + header row
        const parsed = CsvRowSchema.safeParse(rows[i])
        if (!parsed.success) {
          errors.push({ row: rowNum, error: parsed.error.errors[0]?.message ?? 'Validation error' })
          skipped++
          continue
        }

        const { status, score, customFields: csvCf, ...createData } = parsed.data
        try {
          await prisma.lead.create({
            data: {
              ...createData,
              ...(csvCf !== undefined && { customFields: csvCf as Prisma.InputJsonValue }),
              ...(status && { status }),
              ...(score !== undefined && { score }),
              assignedToId: request.user.sub,
            },
          })
          created++
        } catch (e) {
          const msg = e instanceof Error ? e.message : 'Database error'
          errors.push({ row: rowNum, error: msg })
          skipped++
        }
      }

      return reply.code(201).send({ data: { created, skipped, errors }, error: null })
    },
  )

  // ── GET /api/leads/:id ────────────────────────────────────────────────────
  app.get('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const lead = await prisma.lead.findFirst({ where: { id, deletedAt: null } })
    if (!lead) return reply.code(404).send({ data: null, error: 'Lead not found' })
    return { data: withTemp(lead), error: null }
  })

  // ── PATCH /api/leads/:id ──────────────────────────────────────────────────
  app.patch('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const result = UpdateLeadSchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }

    const existing = await prisma.lead.findFirst({ where: { id, deletedAt: null } })
    if (!existing) return reply.code(404).send({ data: null, error: 'Lead not found' })

    const { customFields: updCf, assignedToId, ...updateRest } = result.data
    const updateData: Prisma.LeadUncheckedUpdateInput = {
      ...updateRest,
      ...(updCf !== undefined && { customFields: updCf as Prisma.InputJsonValue }),
      ...(assignedToId !== undefined && { assignedToId }),
    }
    const lead = await prisma.lead.update({ where: { id }, data: updateData })
    return { data: withTemp(lead), error: null }
  })

  // ── DELETE /api/leads/:id (soft) ──────────────────────────────────────────
  app.delete('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const existing = await prisma.lead.findFirst({ where: { id, deletedAt: null } })
    if (!existing) return reply.code(404).send({ data: null, error: 'Lead not found' })

    await prisma.lead.update({ where: { id }, data: { deletedAt: new Date() } })
    return reply.code(204).send()
  })
}
