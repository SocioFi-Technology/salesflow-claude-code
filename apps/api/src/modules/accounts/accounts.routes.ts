import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { requireAuth } from '../../plugins/authenticate.js'
import {
  listAccounts,
  createAccount,
  getAccountById,
  updateAccount,
  softDeleteAccount,
} from './accounts.service.js'

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const ACCOUNT_SIZES = ['SOLO', 'SMALL', 'MEDIUM', 'LARGE', 'ENTERPRISE'] as const

const ListQuerySchema = z.object({
  page:     z.coerce.number().int().min(1).default(1),
  limit:    z.coerce.number().int().min(1).max(100).default(20),
  sort:     z.enum(['createdAt', 'updatedAt', 'name']).default('createdAt'),
  order:    z.enum(['asc', 'desc']).default('desc'),
  search:   z.string().optional(),
  industry: z.string().optional(),
  size:     z.enum(ACCOUNT_SIZES).optional(),
})

const CreateBodySchema = z.object({
  name:     z.string().min(1).max(200),
  domain:   z.string().max(200).optional().nullable(),
  industry: z.string().max(100).optional().nullable(),
  website:  z.string().url().optional().nullable().or(z.literal('')),
  phone:    z.string().max(30).optional().nullable(),
  address:  z.string().max(500).optional().nullable(),
  size:     z.enum(ACCOUNT_SIZES).optional().nullable(),
  location: z.string().max(200).optional().nullable(),
})

const UpdateBodySchema = CreateBodySchema.partial()

function toStatusCode(e: unknown): number {
  return (e as { statusCode?: number }).statusCode ?? 500
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export const accountRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', requireAuth)

  // ── GET /api/accounts ─────────────────────────────────────────────────────
  app.get('/', async (request, reply) => {
    const q = ListQuerySchema.safeParse(request.query)
    if (!q.success) {
      return reply.code(400).send({ data: null, error: q.error.errors[0]?.message })
    }
    const result = await listAccounts(q.data)
    return { data: result, error: null }
  })

  // ── POST /api/accounts ────────────────────────────────────────────────────
  app.post('/', async (request, reply) => {
    const result = CreateBodySchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    try {
      const account = await createAccount(result.data)
      return reply.code(201).send({ data: account, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── GET /api/accounts/:id ─────────────────────────────────────────────────
  app.get('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    try {
      const account = await getAccountById(id)
      return { data: account, error: null }
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── PUT /api/accounts/:id ─────────────────────────────────────────────────
  app.put('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const result = UpdateBodySchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    try {
      const account = await updateAccount(id, result.data)
      return { data: account, error: null }
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── DELETE /api/accounts/:id (soft) ───────────────────────────────────────
  app.delete('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    try {
      await softDeleteAccount(id)
      return reply.code(204).send()
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })
}
