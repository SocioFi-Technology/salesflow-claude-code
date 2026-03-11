import '@fastify/jwt'
import type { Role } from '@salesflow/shared'

declare module '@fastify/jwt' {
  interface FastifyJWT {
    // Shape passed to app.jwt.sign()
    payload: { sub: string; email: string; role: Role }
    // Shape available on request.user after jwtVerify()
    user: { sub: string; email: string; role: Role; iat: number; exp: number }
  }
}
