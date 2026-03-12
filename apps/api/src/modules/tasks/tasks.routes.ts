import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { requireAuth } from '../../plugins/authenticate.js'
import {
  listTasks,
  createTask,
  updateTask,
  completeTask,
  softDeleteTask,
} from './tasks.service.js'

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const RELATED_TYPES  = ['LEAD', 'DEAL', 'CONTACT', 'ACCOUNT'] as const
const TASK_STATUSES  = ['PENDING', 'IN_PROGRESS', 'DONE', 'CANCELLED', 'OVERDUE'] as const
const TASK_PRIORITIES = ['HIGH', 'MEDIUM', 'LOW'] as const
const RECURRENCES    = ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY'] as const

const ListQuerySchema = z.object({
  assigneeId:  z.string().optional(),
  relatedId:   z.string().optional(),
  relatedType: z.enum(RELATED_TYPES).optional(),
  status:      z.enum(TASK_STATUSES).optional(),
  priority:    z.enum(TASK_PRIORITIES).optional(),
  page:        z.coerce.number().int().min(1).default(1),
  limit:       z.coerce.number().int().min(1).max(200).default(50),
})

const CreateBodySchema = z.object({
  title:       z.string().min(1).max(500),
  description: z.string().max(5000).optional().nullable(),
  priority:    z.enum(TASK_PRIORITIES).optional(),
  recurrence:  z.enum(RECURRENCES).optional(),
  dueAt:       z.string().datetime().optional().nullable(),
  relatedId:   z.string().optional().nullable(),
  relatedType: z.enum(RELATED_TYPES).optional().nullable(),
  assigneeId:  z.string().optional().nullable(),
})

const UpdateBodySchema = z.object({
  title:       z.string().min(1).max(500).optional(),
  description: z.string().max(5000).optional().nullable(),
  priority:    z.enum(TASK_PRIORITIES).optional(),
  status:      z.enum(TASK_STATUSES).optional(),
  recurrence:  z.enum(RECURRENCES).optional(),
  dueAt:       z.string().datetime().optional().nullable(),
  relatedId:   z.string().optional().nullable(),
  relatedType: z.enum(RELATED_TYPES).optional().nullable(),
  assigneeId:  z.string().optional().nullable(),
})

function toStatusCode(e: unknown): number {
  return (e as { statusCode?: number }).statusCode ?? 500
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export const taskRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', requireAuth)

  // ── GET /api/tasks ────────────────────────────────────────────────────────
  app.get('/', async (request, reply) => {
    const q = ListQuerySchema.safeParse(request.query)
    if (!q.success) {
      return reply.code(400).send({ data: null, error: q.error.errors[0]?.message })
    }
    const { id: userId, role } = (request as { user: { id: string; role: string } }).user
    const result = await listTasks({ ...q.data, userId, role })
    return reply.send({ data: result, error: null })
  })

  // ── POST /api/tasks ───────────────────────────────────────────────────────
  app.post('/', async (request, reply) => {
    const result = CreateBodySchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    const { id: creatorId } = (request as { user: { id: string } }).user
    try {
      const task = await createTask(result.data, creatorId)
      return reply.code(201).send({ data: task, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── PUT /api/tasks/:id ────────────────────────────────────────────────────
  app.put('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const result = UpdateBodySchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    const { id: userId, role } = (request as { user: { id: string; role: string } }).user
    try {
      const task = await updateTask(id, result.data, { id: userId, role })
      return reply.send({ data: task, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── PATCH /api/tasks/:id/complete ─────────────────────────────────────────
  app.patch('/:id/complete', async (request, reply) => {
    const { id } = request.params as { id: string }
    const { id: userId, role } = (request as { user: { id: string; role: string } }).user
    try {
      const task = await completeTask(id, { id: userId, role })
      return reply.send({ data: task, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── DELETE /api/tasks/:id (soft) ──────────────────────────────────────────
  app.delete('/:id', async (request, reply) => {
    const { id } = request.params as { id: string }
    const { id: userId, role } = (request as { user: { id: string; role: string } }).user
    try {
      await softDeleteTask(id, { id: userId, role })
      return reply.code(204).send()
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })
}
