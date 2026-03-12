import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { requireAuth } from '../../plugins/authenticate.js'
import { listNotifications, markAllRead, markRead } from './notifications.service.js'

const ListQuerySchema = z.object({
  unread: z.enum(['true', 'false']).optional(),
})

export const notificationRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', requireAuth)

  // ── GET /api/notifications ────────────────────────────────────────────────
  app.get('/', async (request, reply) => {
    const q = ListQuerySchema.safeParse(request.query)
    const unreadOnly = q.success && q.data.unread === 'true'
    const { id: userId } = (request as { user: { id: string } }).user
    const result = await listNotifications(userId, unreadOnly)
    return reply.send({ data: result, error: null })
  })

  // ── PATCH /api/notifications/read-all ─────────────────────────────────────
  app.patch('/read-all', async (request, reply) => {
    const { id: userId } = (request as { user: { id: string } }).user
    await markAllRead(userId)
    return reply.send({ data: { ok: true }, error: null })
  })

  // ── PATCH /api/notifications/:id/read ─────────────────────────────────────
  app.patch('/:id/read', async (request, reply) => {
    const { id } = request.params as { id: string }
    const { id: userId } = (request as { user: { id: string } }).user
    await markRead(id, userId)
    return reply.send({ data: { ok: true }, error: null })
  })
}
