import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { requireAuth } from '../../plugins/authenticate.js'
import { slidingWindowLimit } from '../../lib/redis.js'
import { draftFollowup, rateDraft, markDraftUsed } from './ai.service.js'

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const DraftRequestSchema = z.object({
  leadId:    z.string().cuid().optional(),
  dealId:    z.string().cuid().optional(),
  contactId: z.string().cuid().optional(),
  tone:      z.enum(['professional', 'friendly', 'concise']),
})

const RatingSchema = z.object({
  rating: z.number().int().min(1).max(5),
})

// ---------------------------------------------------------------------------
// Helper
// ---------------------------------------------------------------------------

function toStatusCode(e: unknown): number {
  return (e as { statusCode?: number }).statusCode ?? 500
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export const aiRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', requireAuth)

  // ── POST /api/ai/draft-followup ───────────────────────────────────────────
  app.post('/draft-followup', async (request, reply) => {
    const parsed = DraftRequestSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ data: null, error: parsed.error.errors[0]?.message })
    }

    const userId = request.user.sub

    // Rate-limit: 20 drafts per hour per user
    const rateKey = `rate:ai:draft:${userId}`
    const limit   = await slidingWindowLimit(rateKey, 20, 60 * 60 * 1000)
    if (!limit.allowed) {
      const retryAfterSec = Math.ceil(limit.retryAfterMs / 1000)
      return reply
        .code(429)
        .header('Retry-After', String(retryAfterSec))
        .send({ data: null, error: `Rate limit exceeded. Try again in ${retryAfterSec}s.` })
    }

    try {
      const result = await draftFollowup({ ...parsed.data, userId })
      return reply.code(201).send({ data: result, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── PATCH /api/ai/drafts/:id/rating ───────────────────────────────────────
  app.patch('/drafts/:id/rating', async (request, reply) => {
    const { id } = request.params as { id: string }
    const parsed  = RatingSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ data: null, error: parsed.error.errors[0]?.message })
    }

    try {
      await rateDraft(id, parsed.data.rating, request.user.sub)
      return reply.code(204).send()
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── PATCH /api/ai/drafts/:id/used ─────────────────────────────────────────
  app.patch('/drafts/:id/used', async (request, reply) => {
    const { id } = request.params as { id: string }
    try {
      await markDraftUsed(id, request.user.sub)
      return reply.code(204).send()
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })
}
