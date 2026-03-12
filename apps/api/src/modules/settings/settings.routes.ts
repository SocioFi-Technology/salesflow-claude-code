import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { requireAuth, requireRole } from '../../plugins/authenticate.js'
import {
  getLeadSources,
  saveLeadSources,
  getScoringWeights,
  saveScoringWeights,
  listUsers,
  updateUserRole,
  deactivateUser,
  reactivateUser,
  listApiKeys,
  createApiKey,
  revokeApiKey,
} from './settings.service.js'

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const LeadSourcesSchema = z.object({
  sources: z.array(z.string().min(1)).min(1),
})

const ScoringWeightsSchema = z.object({
  profile:    z.number().int().min(0).max(100),
  engagement: z.number().int().min(0).max(100),
  recency:    z.number().int().min(0).max(100),
  pipeline:   z.number().int().min(0).max(100),
})

const UpdateRoleSchema = z.object({
  role: z.enum(['ADMIN', 'MANAGER', 'REP', 'VIEWER']),
})

const CreateApiKeySchema = z.object({
  name: z.string().min(1).max(100),
})

function toStatusCode(e: unknown): number {
  return (e as { statusCode?: number }).statusCode ?? 500
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export const settingsRoutes: FastifyPluginAsync = async (app) => {
  const adminGuard = [requireAuth, requireRole(['ADMIN'])]

  // ── GET /api/settings/lead-sources ────────────────────────────────────────
  app.get('/lead-sources', { preHandler: adminGuard }, async (_req, reply) => {
    const sources = await getLeadSources()
    return reply.send({ data: sources, error: null })
  })

  // ── PUT /api/settings/lead-sources ────────────────────────────────────────
  app.put('/lead-sources', { preHandler: adminGuard }, async (request, reply) => {
    const parsed = LeadSourcesSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ data: null, error: parsed.error.errors[0]?.message })
    }
    await saveLeadSources(parsed.data.sources)
    return reply.send({ data: parsed.data.sources, error: null })
  })

  // ── GET /api/settings/scoring-weights ─────────────────────────────────────
  app.get('/scoring-weights', { preHandler: adminGuard }, async (_req, reply) => {
    const weights = await getScoringWeights()
    return reply.send({ data: weights, error: null })
  })

  // ── PUT /api/settings/scoring-weights ─────────────────────────────────────
  app.put('/scoring-weights', { preHandler: adminGuard }, async (request, reply) => {
    const parsed = ScoringWeightsSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ data: null, error: parsed.error.errors[0]?.message })
    }
    try {
      await saveScoringWeights(parsed.data)
      return reply.send({ data: parsed.data, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── GET /api/settings/users ───────────────────────────────────────────────
  app.get('/users', { preHandler: adminGuard }, async (_req, reply) => {
    const users = await listUsers()
    return reply.send({ data: users, error: null })
  })

  // ── PATCH /api/settings/users/:id/role ───────────────────────────────────
  app.patch('/users/:id/role', { preHandler: adminGuard }, async (request, reply) => {
    const { id }  = request.params as { id: string }
    const parsed  = UpdateRoleSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ data: null, error: parsed.error.errors[0]?.message })
    }
    try {
      const user = await updateUserRole(id, parsed.data.role, request.user.sub)
      return reply.send({ data: user, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── PATCH /api/settings/users/:id/deactivate ─────────────────────────────
  app.patch('/users/:id/deactivate', { preHandler: adminGuard }, async (request, reply) => {
    const { id } = request.params as { id: string }
    try {
      const user = await deactivateUser(id, request.user.sub)
      return reply.send({ data: user, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── PATCH /api/settings/users/:id/reactivate ─────────────────────────────
  app.patch('/users/:id/reactivate', { preHandler: adminGuard }, async (request, reply) => {
    const { id } = request.params as { id: string }
    try {
      const user = await reactivateUser(id)
      return reply.send({ data: user, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── POST /api/settings/users/invite  (stub) ───────────────────────────────
  app.post('/users/invite', { preHandler: adminGuard }, async (request, reply) => {
    // TODO: send invite email in production
    const { email } = request.body as { email?: string }
    if (!email) return reply.code(400).send({ data: null, error: 'Email is required' })
    return reply.code(202).send({ data: { invited: true, email }, error: null })
  })

  // ── GET /api/settings/api-keys ────────────────────────────────────────────
  app.get('/api-keys', { preHandler: adminGuard }, async (request, reply) => {
    const keys = await listApiKeys(request.user.sub)
    return reply.send({ data: keys, error: null })
  })

  // ── POST /api/settings/api-keys ───────────────────────────────────────────
  app.post('/api-keys', { preHandler: adminGuard }, async (request, reply) => {
    const parsed = CreateApiKeySchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({ data: null, error: parsed.error.errors[0]?.message })
    }
    try {
      const key = await createApiKey(request.user.sub, parsed.data.name)
      return reply.code(201).send({ data: key, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── DELETE /api/settings/api-keys/:id  (revoke) ───────────────────────────
  app.delete('/api-keys/:id', { preHandler: adminGuard }, async (request, reply) => {
    const { id } = request.params as { id: string }
    try {
      const key = await revokeApiKey(id, request.user.sub)
      return reply.send({ data: key, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })
}
