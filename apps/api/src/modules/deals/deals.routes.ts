import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { requireAuth } from '../../plugins/authenticate.js'
import {
  listDeals,
  createDeal,
  getDealById,
  updateDeal,
  moveDealStage,
  softDeleteDeal,
} from './deals.service.js'
import { scoringEmitter } from '../scoring/scoring.service.js'

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const ListQuerySchema = z.object({
  page:       z.coerce.number().int().min(1).default(1),
  limit:      z.coerce.number().int().min(1).max(100).default(20),
  sort:       z.enum(['createdAt', 'updatedAt', 'value', 'title', 'stageEnteredAt']).default('createdAt'),
  order:      z.enum(['asc', 'desc']).default('desc'),
  search:     z.string().optional(),
  stageId:    z.string().optional(),
  pipelineId: z.string().optional(),
  ownerId:    z.string().optional(),
  minValue:   z.coerce.number().min(0).optional(),
  maxValue:   z.coerce.number().min(0).optional(),
})

const CreateBodySchema = z.object({
  title:             z.string().min(1).max(300),
  value:             z.number().min(0).optional(),
  currency:          z.string().length(3).optional(),
  probability:       z.number().int().min(0).max(100).optional(),
  contactId:         z.string().cuid(),
  leadId:            z.string().cuid().optional().nullable(),
  accountId:         z.string().cuid().optional().nullable(),
  pipelineId:        z.string().cuid().optional().nullable(),
  stageId:           z.string().cuid().optional().nullable(),
  ownerId:           z.string().cuid().optional().nullable(),
  expectedCloseDate: z.string().datetime().optional().nullable(),
})

const UpdateBodySchema = CreateBodySchema.partial().omit({ contactId: true }).extend({
  contactId: z.string().cuid().optional(),
})

const MoveStageBodySchema = z.object({
  stageId: z.string().cuid(),
})

function toStatusCode(e: unknown): number {
  return (e as { statusCode?: number }).statusCode ?? 500
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export const dealRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', requireAuth)

  // ── GET /api/deals ────────────────────────────────────────────────────────
  app.get('/', async (request, reply) => {
    const q = ListQuerySchema.safeParse(request.query)
    if (!q.success) {
      return reply.code(400).send({ data: null, error: q.error.errors[0]?.message })
    }
    const { id: userId, role: userRole } = (request as { user: { id: string; role: string } }).user
    const result = await listDeals(q.data, userRole, userId)
    return reply.send({ data: result, error: null })
  })

  // ── POST /api/deals ───────────────────────────────────────────────────────
  app.post('/', async (request, reply) => {
    const result = CreateBodySchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    const { id: userId } = (request as { user: { id: string } }).user
    try {
      const deal = await createDeal(result.data, userId)
      return reply.code(201).send({ data: deal, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── GET /api/deals/:id ────────────────────────────────────────────────────
  app.get('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    try {
      const deal = await getDealById(id)
      return reply.send({ data: deal, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── PUT /api/deals/:id ────────────────────────────────────────────────────
  app.put('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const result = UpdateBodySchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    try {
      const deal = await updateDeal(id, result.data)
      return reply.send({ data: deal, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── PATCH /api/deals/:id/stage ────────────────────────────────────────────
  app.patch('/:id/stage', async (request, reply) => {
    const { id } = request.params as { id: string }
    const result = MoveStageBodySchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    const { id: userId } = (request as { user: { id: string } }).user
    try {
      const { deal, leadId } = await moveDealStage(id, result.data.stageId, userId)
      if (leadId) scoringEmitter.emit('score:lead', leadId)
      return reply.send({ data: deal, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── DELETE /api/deals/:id (soft) ──────────────────────────────────────────
  app.delete('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    try {
      await softDeleteDeal(id)
      return reply.code(204).send()
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })
}
