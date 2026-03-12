import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { requireAuth } from '../../plugins/authenticate.js'
import {
  listActivities,
  createActivity,
  updateActivity,
  softDeleteActivity,
  getActivityRef,
} from './activities.service.js'
import { scoringEmitter } from '../scoring/scoring.service.js'

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const ACTIVITY_TYPES  = ['NOTE', 'CALL', 'EMAIL', 'MEETING', 'STATUS_CHANGE', 'SCORE_CHANGE', 'AI_DRAFT'] as const
const RELATED_TYPES   = ['LEAD', 'DEAL', 'CONTACT', 'ACCOUNT'] as const
const DIRECTIONS      = ['INBOUND', 'OUTBOUND'] as const

const ListQuerySchema = z.object({
  relatedId:   z.string().optional(),
  relatedType: z.enum(RELATED_TYPES).optional(),
  type:        z.enum(ACTIVITY_TYPES).optional(),
  userId:      z.string().optional(),
  dateFrom:    z.string().optional(),
  dateTo:      z.string().optional(),
  page:        z.coerce.number().int().min(1).default(1),
  limit:       z.coerce.number().int().min(1).max(200).default(50),
})

const CreateBodySchema = z.object({
  type:        z.enum(ACTIVITY_TYPES),
  relatedId:   z.string().min(1),
  relatedType: z.enum(RELATED_TYPES),
  direction:   z.enum(DIRECTIONS).optional().nullable(),
  body:        z.string().max(50_000).optional().nullable(),
  // Type-specific fields
  subject:     z.string().max(500).optional().nullable(),
  duration:    z.number().int().min(0).optional().nullable(),
  callOutcome: z.string().max(50).optional().nullable(),
  attendees:   z.array(z.string()).optional().nullable(),
  location:    z.string().max(300).optional().nullable(),
  outcome:     z.string().max(2000).optional().nullable(),
})

const UpdateBodySchema = z.object({
  direction:   z.enum(DIRECTIONS).optional().nullable(),
  body:        z.string().max(50_000).optional().nullable(),
  subject:     z.string().max(500).optional().nullable(),
  duration:    z.number().int().min(0).optional().nullable(),
  callOutcome: z.string().max(50).optional().nullable(),
  attendees:   z.array(z.string()).optional().nullable(),
  location:    z.string().max(300).optional().nullable(),
  outcome:     z.string().max(2000).optional().nullable(),
})

function toStatusCode(e: unknown): number {
  return (e as { statusCode?: number }).statusCode ?? 500
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export const activityRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', requireAuth)

  // ── GET /api/activities ───────────────────────────────────────────────────
  app.get('/', async (request, reply) => {
    const q = ListQuerySchema.safeParse(request.query)
    if (!q.success) {
      return reply.code(400).send({ data: null, error: q.error.errors[0]?.message })
    }
    const result = await listActivities(q.data)
    return reply.send({ data: result, error: null })
  })

  // ── POST /api/activities ──────────────────────────────────────────────────
  app.post('/', async (request, reply) => {
    const result = CreateBodySchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    const { id: userId } = (request as { user: { id: string } }).user
    try {
      const activity = await createActivity(result.data, userId)
      // Trigger async rescore when an activity is logged against a lead
      if (result.data.relatedType === 'LEAD') {
        scoringEmitter.emit('score:lead', result.data.relatedId)
      }
      return reply.code(201).send({ data: activity, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── PUT /api/activities/:id ───────────────────────────────────────────────
  app.put('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const result = UpdateBodySchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    const { id: userId, role } = (request as { user: { id: string; role: string } }).user
    try {
      const activity = await updateActivity(id, result.data, { id: userId, role })
      return reply.send({ data: activity, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── DELETE /api/activities/:id (soft) ─────────────────────────────────────
  app.delete('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const { id: userId, role } = (request as { user: { id: string; role: string } }).user
    const actRef = await getActivityRef(id)
    try {
      await softDeleteActivity(id, { id: userId, role })
      if (actRef?.relatedType === 'LEAD') {
        scoringEmitter.emit('score:lead', actRef.relatedId)
      }
      return reply.code(204).send()
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })
}
