import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { requireAuth } from '../../plugins/authenticate.js'
import {
  listPipelines,
  createPipeline,
  reorderStages,
  createStage,
  updateStage,
  archiveStage,
} from './pipelines.service.js'

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const StageInputSchema = z.object({
  name:        z.string().min(1).max(100),
  probability: z.number().int().min(0).max(100),
  order:       z.number().int().min(0),
  color:       z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional().nullable(),
  slaDays:     z.number().int().min(1).optional().nullable(),
})

const CreateBodySchema = z.object({
  name:      z.string().min(1).max(200),
  isDefault: z.boolean().optional(),
  stages:    z.array(StageInputSchema).optional(),
})

const ReorderBodySchema = z.object({
  stages: z.array(
    z.object({
      id:    z.string().cuid(),
      order: z.number().int().min(0),
    }),
  ).min(1),
})

const UpdateStageSchema = z.object({
  name:        z.string().min(1).max(100).optional(),
  probability: z.number().int().min(0).max(100).optional(),
  order:       z.number().int().min(0).optional(),
  color:       z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional().nullable(),
  slaDays:     z.number().int().min(1).optional().nullable(),
})

function toStatusCode(e: unknown): number {
  return (e as { statusCode?: number }).statusCode ?? 500
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export const pipelineRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preHandler', requireAuth)

  // ── GET /api/pipelines ────────────────────────────────────────────────────
  app.get('/', async (_request, reply) => {
    const pipelines = await listPipelines()
    return reply.send({ data: pipelines, error: null })
  })

  // ── POST /api/pipelines ───────────────────────────────────────────────────
  app.post('/', async (request, reply) => {
    const result = CreateBodySchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    try {
      const pipeline = await createPipeline(result.data)
      return reply.code(201).send({ data: pipeline, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── PUT /api/pipelines/:id/stages  (reorder) ──────────────────────────────
  app.put('/:id/stages', async (request, reply) => {
    const { id } = request.params as { id: string }
    const result = ReorderBodySchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    try {
      const pipeline = await reorderStages(id, result.data.stages)
      return reply.send({ data: pipeline, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── POST /api/pipelines/:id/stages ────────────────────────────────────────
  app.post('/:id/stages', async (request, reply) => {
    const { id }  = request.params as { id: string }
    const result  = StageInputSchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    try {
      const stage = await createStage(id, result.data)
      return reply.code(201).send({ data: stage, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── PUT /api/pipelines/:id/stages/:stageId ────────────────────────────────
  app.put('/:id/stages/:stageId', async (request, reply) => {
    const { id, stageId } = request.params as { id: string; stageId: string }
    const result          = UpdateStageSchema.safeParse(request.body)
    if (!result.success) {
      return reply.code(400).send({ data: null, error: result.error.errors[0]?.message })
    }
    try {
      const stage = await updateStage(id, stageId, result.data)
      return reply.send({ data: stage, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── DELETE /api/pipelines/:id/stages/:stageId  (soft-archive) ────────────
  app.delete('/:id/stages/:stageId', async (request, reply) => {
    const { id, stageId } = request.params as { id: string; stageId: string }
    try {
      const stage = await archiveStage(id, stageId)
      return reply.send({ data: stage, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })
}
