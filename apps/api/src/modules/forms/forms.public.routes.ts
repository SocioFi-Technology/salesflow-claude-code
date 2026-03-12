import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { getPublicForm, submitForm } from './forms.service.js'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

const SubmitBodySchema = z.record(z.string(), z.unknown())

function toStatusCode(e: unknown): number {
  return (e as { statusCode?: number }).statusCode ?? 500
}

/**
 * Public (no auth) form routes — served to embedded forms on external sites.
 * CORS is open (*) for all origins.
 *
 * Registered under /api/public/forms
 */
export const formPublicRoutes: FastifyPluginAsync = async (app) => {
  // Override CORS for all routes in this plugin scope
  app.addHook('onSend', async (_request, reply) => {
    for (const [key, value] of Object.entries(CORS_HEADERS)) {
      reply.header(key, value)
    }
  })

  // Handle OPTIONS preflight for all routes in this scope
  app.options('*', async (_request, reply) => {
    reply.headers(CORS_HEADERS).code(204).send()
  })

  // ── GET /api/public/forms/:formId ─────────────────────────────────────────
  // Returns public form config (title + fields) — no sensitive data
  app.get('/:formId', async (request, reply) => {
    const { formId } = request.params as { formId: string }
    try {
      const form = await getPublicForm(formId)
      return { data: { id: form.id, title: form.title, fields: form.fields }, error: null }
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })

  // ── POST /api/public/forms/:formId/submit ─────────────────────────────────
  // Creates a lead from form submission. Rate-limited by global middleware.
  // Honeypot: _hp field must be empty (if present, silently succeed but skip)
  app.post('/:formId/submit', async (request, reply) => {
    const { formId } = request.params as { formId: string }

    const bodyResult = SubmitBodySchema.safeParse(request.body)
    if (!bodyResult.success) {
      return reply.code(400).send({ data: null, error: 'Invalid request body' })
    }

    const body = bodyResult.data

    // Honeypot anti-spam: if _hp is filled by a bot, silently succeed
    if (body['_hp'] && String(body['_hp']).trim() !== '') {
      return reply.code(201).send({ data: { success: true }, error: null })
    }

    // Strip internal fields before passing to service
    const { _hp: _ignored, ...submitData } = body

    try {
      const result = await submitForm(formId, submitData as Record<string, unknown>)
      return reply.code(201).send({ data: { success: true, ...result }, error: null })
    } catch (e) {
      return reply.code(toStatusCode(e)).send({ data: null, error: (e as Error).message })
    }
  })
}
