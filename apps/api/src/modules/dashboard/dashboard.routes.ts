import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { requireAuth } from '../../plugins/authenticate.js'
import { getDashboardSummary, type DashboardRange } from './dashboard.service.js'

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

const RANGES = ['thisWeek', 'thisMonth', 'last30', 'thisQuarter', 'custom'] as const

const QuerySchema = z.object({
  range:     z.enum(RANGES).default('last30'),
  startDate: z.string().optional(),
  endDate:   z.string().optional(),
})

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export const dashboardRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', requireAuth)

  // ── GET /api/dashboard/summary ────────────────────────────────────────────
  app.get('/summary', async (request, reply) => {
    const q = QuerySchema.safeParse(request.query)
    if (!q.success) {
      return reply.code(400).send({ data: null, error: q.error.errors[0]?.message })
    }

    if (q.data.range === 'custom' && (!q.data.startDate || !q.data.endDate)) {
      return reply.code(400).send({
        data:  null,
        error: 'startDate and endDate are required for custom range',
      })
    }

    const { id: userId, role } = (request as { user: { id: string; role: string } }).user

    try {
      const summary = await getDashboardSummary({
        userId,
        role,
        range:     q.data.range as DashboardRange,
        startDate: q.data.startDate,
        endDate:   q.data.endDate,
      })
      return reply.send({ data: summary, error: null })
    } catch (e) {
      app.log.error(e)
      return reply.code(500).send({ data: null, error: (e as Error).message })
    }
  })
}
