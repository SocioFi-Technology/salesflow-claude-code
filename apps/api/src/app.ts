import Fastify from 'fastify'
import cors from '@fastify/cors'
import helmet from '@fastify/helmet'
import jwt from '@fastify/jwt'
import rateLimit from '@fastify/rate-limit'
import { healthRoutes } from './routes/health.js'
import { authRoutes } from './routes/auth.js'
import { leadRoutes } from './routes/leads.js'

export async function buildApp() {
  const app = Fastify({
    logger: {
      transport:
        process.env.NODE_ENV === 'development'
          ? { target: 'pino-pretty' }
          : undefined,
    },
  })

  // Security
  await app.register(helmet)
  await app.register(cors, {
    origin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
    credentials: true,
  })
  await app.register(rateLimit, { max: 200, timeWindow: '1 minute' })

  // Auth
  await app.register(jwt, {
    secret: process.env.JWT_SECRET ?? 'change-me-in-production',
  })

  // Routes
  await app.register(healthRoutes, { prefix: '/api' })
  await app.register(authRoutes, { prefix: '/api/auth' })
  await app.register(leadRoutes, { prefix: '/api/leads' })

  // Global error handler — uniform { data, error } envelope
  app.setErrorHandler((error, _req, reply) => {
    app.log.error(error)
    reply.status(error.statusCode ?? 500).send({
      data: null,
      error: error.message ?? 'Internal server error',
    })
  })

  return app
}
