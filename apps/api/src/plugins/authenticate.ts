import type { FastifyRequest, FastifyReply } from 'fastify'

/**
 * Fastify preHandler — verifies the Bearer JWT and populates request.user.
 * Use as: { preHandler: [authenticate] }
 */
export async function authenticate(request: FastifyRequest, reply: FastifyReply) {
  try {
    await request.jwtVerify()
  } catch {
    reply.code(401).send({ data: null, error: 'Unauthorized' })
  }
}
