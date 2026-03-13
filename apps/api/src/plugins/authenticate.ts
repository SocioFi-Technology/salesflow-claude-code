import type { FastifyRequest, FastifyReply } from 'fastify'
import type { Role } from '@salesflow/shared'

/**
 * Verifies the Bearer JWT and populates request.user.
 * Use as: { preHandler: [requireAuth] }
 */
export async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
  try {
    await request.jwtVerify()
  } catch {
    return reply.code(401).send({ data: null, error: 'Unauthorized' })
  }
}

/**
 * Returns a preHandler that allows only users whose role is in the given list.
 * Must be composed after requireAuth so request.user is already populated.
 * Use as: { preHandler: [requireAuth, requireRole(['ADMIN', 'MANAGER'])] }
 */
export function requireRole(roles: Role[]) {
  return async function (request: FastifyRequest, reply: FastifyReply) {
    if (!roles.includes(request.user.role as Role)) {
      return reply.code(403).send({ data: null, error: 'Forbidden' })
    }
  }
}
