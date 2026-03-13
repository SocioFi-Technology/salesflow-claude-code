import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { requireAuth, requireRole } from '../../plugins/authenticate.js'
import {
  listForms,
  createForm,
  getFormById,
  updateForm,
  deleteForm,
  FormFieldSchema,
} from './forms.service.js'

const CreateFormBodySchema = z.object({
  title: z.string().min(1).max(200),
  fields: z.array(FormFieldSchema).min(1).optional(),
  redirectUrl: z.string().url().optional().nullable(),
  assignToId: z.string().optional().nullable(),
})

const UpdateFormBodySchema = z.object({
  title: z.string().min(1).max(200).optional(),
  fields: z.array(FormFieldSchema).min(1).optional(),
  redirectUrl: z.string().url().optional().nullable(),
  isActive: z.boolean().optional(),
  assignToId: z.string().optional().nullable(),
})

function toStatusCode(e: unknown): number {
  return (e as { statusCode?: number }).statusCode ?? 500
}

/**
 * Authenticated form management routes.
 * All endpoints require MANAGER or ADMIN role.
 */
export const formRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', requireAuth)
  app.addHook('preHandler', requireRole(['ADMIN', 'MANAGER']))

  // ── GET /api/forms ────────────────────────────────────────────────────────
  app.get('/', async (_request, _reply) => {
    const forms = await listForms()
    return { data: forms, error: null }
  })

  // ── POST /api/forms ───────────────────────────────────────────────────────
  app.post('/', async (request, reply) => {
    const result = CreateFormBodySchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    const form = await createForm(result.data)
    return reply.code(201).send({ data: form, error: null })
  })

  // ── GET /api/forms/:id ────────────────────────────────────────────────────
  app.get('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    try {
      const form = await getFormById(id)
      return { data: form, error: null }
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── PUT /api/forms/:id ────────────────────────────────────────────────────
  app.put('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const result = UpdateFormBodySchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    try {
      const form = await updateForm(id, result.data)
      return { data: form, error: null }
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── DELETE /api/forms/:id (soft) ──────────────────────────────────────────
  app.delete('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    try {
      await deleteForm(id)
      return reply.code(204).send()
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })
}
