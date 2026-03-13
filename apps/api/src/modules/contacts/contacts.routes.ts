import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { requireAuth } from '../../plugins/authenticate.js'
import {
  listContacts,
  createContact,
  getContactById,
  updateContact,
  softDeleteContact,
  addContactTags,
  removeContactTags,
} from './contacts.service.js'

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const ListQuerySchema = z.object({
  page:      z.coerce.number().int().min(1).default(1),
  limit:     z.coerce.number().int().min(1).max(100).default(20),
  sort:      z.enum(['createdAt', 'updatedAt', 'firstName', 'lastName']).default('createdAt'),
  order:     z.enum(['asc', 'desc']).default('desc'),
  search:    z.string().optional(),
  accountId: z.string().optional(),
  tags:      z.union([z.string(), z.array(z.string())]).optional().transform((v) =>
    v === undefined ? undefined : Array.isArray(v) ? v : [v],
  ),
})

const CreateBodySchema = z.object({
  firstName:        z.string().min(1).max(100),
  lastName:         z.string().min(1).max(100),
  email:            z.string().email().optional().nullable(),
  phone:            z.string().max(30).optional().nullable(),
  jobTitle:         z.string().max(200).optional().nullable(),
  accountId:        z.string().optional().nullable(),
  tags:             z.array(z.string()).optional(),
  preferredChannel: z.string().max(50).optional().nullable(),
  timezone:         z.string().max(100).optional().nullable(),
  optOut:           z.boolean().optional(),
})

const UpdateBodySchema = CreateBodySchema.partial()

const TagsBodySchema = z.object({
  tags: z.array(z.string().min(1)).min(1),
})

function toStatusCode(e: unknown): number {
  return (e as { statusCode?: number }).statusCode ?? 500
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export const contactRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', requireAuth)

  // ── GET /api/contacts ─────────────────────────────────────────────────────
  app.get('/', async (request, reply) => {
    const q = ListQuerySchema.safeParse(request.query)
    if (!q.success) {
      return reply.code(400).send({ data: null, error: q.error.errors[0]?.message })
    }
    const result = await listContacts(q.data)
    return { data: result, error: null }
  })

  // ── POST /api/contacts ────────────────────────────────────────────────────
  app.post('/', async (request, reply) => {
    const result = CreateBodySchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    try {
      const contact = await createContact(result.data)
      return reply.code(201).send({ data: contact, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── GET /api/contacts/:id ─────────────────────────────────────────────────
  app.get('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    try {
      const contact = await getContactById(id)
      return { data: contact, error: null }
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── PUT /api/contacts/:id ─────────────────────────────────────────────────
  app.put('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const result = UpdateBodySchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    try {
      const contact = await updateContact(id, result.data)
      return { data: contact, error: null }
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── DELETE /api/contacts/:id (soft) ───────────────────────────────────────
  app.delete('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    try {
      await softDeleteContact(id)
      return reply.code(204).send()
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── POST /api/contacts/:id/tags ───────────────────────────────────────────
  app.post('/:id/tags', async (request, reply) => {
    const { id } = request.params as { id: string }
    const result = TagsBodySchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    try {
      const contact = await addContactTags(id, result.data.tags)
      return { data: contact, error: null }
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── DELETE /api/contacts/:id/tags ─────────────────────────────────────────
  app.delete('/:id/tags', async (request, reply) => {
    const { id } = request.params as { id: string }
    const result = TagsBodySchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    try {
      const contact = await removeContactTags(id, result.data.tags)
      return { data: contact, error: null }
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })
}
