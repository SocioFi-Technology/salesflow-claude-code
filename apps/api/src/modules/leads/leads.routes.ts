import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { requireAuth, requireRole } from '../../plugins/authenticate.js'
import { CreateLeadSchema, UpdateLeadSchema } from '@salesflow/shared'
import {
  listLeads,
  createLead,
  getLeadById,
  updateLead,
  softDeleteLead,
  importLeads,
  overrideLeadScore,
} from './leads.service.js'
import { calculateLeadScore } from '../scoring/scoring.service.js'

// ---------------------------------------------------------------------------
// Query / body schemas
// ---------------------------------------------------------------------------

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
  assignedToId: z.string().optional(),
  scoreMin: z.coerce.number().int().min(0).max(100).optional(),
  scoreMax: z.coerce.number().int().min(0).max(100).optional(),
  search: z.string().optional(),
})

const CreateLeadBodySchema = CreateLeadSchema.extend({
  assignedToId: z.string().optional().nullable(),
})

// ---------------------------------------------------------------------------
// Helper to forward service errors as HTTP responses
// ---------------------------------------------------------------------------

function toStatusCode(e: unknown): number {
  return (e as { statusCode?: number }).statusCode ?? 500
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export const leadRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', requireAuth)

  // ── GET /api/leads ────────────────────────────────────────────────────────
  app.get('/', async (request, reply) => {
    const q = ListQuerySchema.safeParse(request.query)
    if (!q.success) {
      return reply.code(400).send({ data: null, error: q.error.errors[0]?.message })
    }
    const result = await listLeads({
      ...q.data,
      userId: request.user.sub,
      role: request.user.role,
    })
    return { data: result, error: null }
  })

  // ── POST /api/leads ───────────────────────────────────────────────────────
  app.post('/', async (request, reply) => {
    const result = CreateLeadBodySchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    const { lead, warning } = await createLead(result.data, request.user.sub)
    return reply.code(201).send({ data: { lead, ...(warning && { warning }) }, error: null })
  })

  // ── POST /api/leads/import ────────────────────────────────────────────────
  // Accepts multipart/form-data:
  //   file        — CSV file
  //   columnMapping — JSON: { "csv_col": "prisma_field", ... }
  //   strategy    — "skip" | "overwrite" | "create_new"
  app.post(
    '/import',
    { preHandler: [requireRole(['ADMIN', 'MANAGER', 'REP'])] },
    async (request, reply) => {
      let csvText = ''
      let columnMapping: Record<string, string> = {}
      let strategy: 'skip' | 'overwrite' | 'create_new' = 'skip'

      for await (const part of request.parts()) {
        if (part.type === 'file' && part.fieldname === 'file') {
          const chunks: Buffer[] = []
          for await (const chunk of part.file) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
          }
          csvText = Buffer.concat(chunks).toString('utf-8')
        } else if (part.type === 'field') {
          if (part.fieldname === 'columnMapping') {
            try {
              columnMapping = JSON.parse(part.value as string)
            } catch {
              return reply
                .code(400)
                .send({ data: null, error: 'columnMapping must be valid JSON' })
            }
          } else if (part.fieldname === 'strategy') {
            const v = part.value as string
            if (v === 'skip' || v === 'overwrite' || v === 'create_new') {
              strategy = v
            }
          }
        }
      }

      if (!csvText) {
        return reply.code(400).send({ data: null, error: 'CSV file is required' })
      }

      try {
        const result = await importLeads({ csvText, columnMapping, strategy, assignedToId: request.user.sub })
        return reply.code(201).send({ data: result, error: null })
      } catch (e) {
        return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
      }
    },
  )

  // ── GET /api/leads/:id ────────────────────────────────────────────────────
  app.get('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    try {
      const lead = await getLeadById(id)
      return { data: lead, error: null }
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── PUT /api/leads/:id ────────────────────────────────────────────────────
  app.put('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const result = UpdateLeadSchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    try {
      const lead = await updateLead(id, result.data, request.user)
      return { data: lead, error: null }
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── DELETE /api/leads/:id (soft) ──────────────────────────────────────────
  app.delete('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    try {
      await softDeleteLead(id, request.user)
      return reply.code(204).send()
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── PUT /api/leads/:id/score  (manual override) ───────────────────────────
  const ScoreOverrideSchema = z.object({
    score:  z.number().int().min(0).max(100),
    reason: z.string().max(1000).optional(),
  })

  app.put('/:id/score', async (request, reply) => {
    const { id } = request.params as { id: string }
    const result = ScoreOverrideSchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    try {
      const lead = await overrideLeadScore(id, result.data.score, result.data.reason, request.user.sub)
      return { data: lead, error: null }
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── GET /api/leads/:id/score-breakdown ────────────────────────────────────
  app.get('/:id/score-breakdown', async (request, reply) => {
    const { id } = request.params as { id: string }
    try {
      const breakdown = await calculateLeadScore(id)
      return { data: breakdown, error: null }
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })
}
