import Fastify from 'fastify'
import cors from '@fastify/cors'
import helmet from '@fastify/helmet'
import jwt from '@fastify/jwt'
import multipart from '@fastify/multipart'
import rateLimit from '@fastify/rate-limit'
import { healthRoutes } from './routes/health.js'
import { authRoutes } from './routes/auth.js'
import { leadRoutes } from './modules/leads/leads.routes.js'
import { formRoutes } from './modules/forms/forms.routes.js'
import { formPublicRoutes } from './modules/forms/forms.public.routes.js'
import { publicRoutes } from './modules/public/public.routes.js'
import { embedRoutes } from './modules/public/embed.routes.js'
import { contactRoutes } from './modules/contacts/contacts.routes.js'
import { accountRoutes } from './modules/accounts/accounts.routes.js'
import { pipelineRoutes } from './modules/pipelines/pipelines.routes.js'
import { dealRoutes } from './modules/deals/deals.routes.js'
import { activityRoutes }      from './modules/activities/activities.routes.js'
import { taskRoutes }           from './modules/tasks/tasks.routes.js'
import { notificationRoutes }   from './modules/notifications/notifications.routes.js'
import { dashboardRoutes }      from './modules/dashboard/dashboard.routes.js'
import { aiRoutes }             from './modules/ai/ai.routes.js'
import { settingsRoutes }       from './modules/settings/settings.routes.js'
import { startOverdueCron }     from './jobs/overdueTasks.js'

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
  await app.register(helmet, {
    // Allow the embed page to load in iframes on external domains
    crossOriginEmbedderPolicy: false,
    // Disable CSP globally — public HTML pages need inline scripts for the form
    contentSecurityPolicy: false,
  })
  await app.register(cors, {
    // Accept all origins: public embed endpoints need *, authed endpoints
    // are protected by JWT (not cookies) so open CORS is safe here.
    origin: true,
    credentials: true,
  })
  await app.register(rateLimit, { max: 200, timeWindow: '1 minute' })
  await app.register(multipart)

  // Auth
  await app.register(jwt, {
    secret: process.env.JWT_SECRET ?? 'change-me-in-production',
  })

  // Routes
  await app.register(healthRoutes, { prefix: '/api' })
  await app.register(authRoutes, { prefix: '/api/auth' })
  await app.register(leadRoutes, { prefix: '/api/leads' })
  await app.register(formRoutes, { prefix: '/api/forms' })
  await app.register(formPublicRoutes, { prefix: '/api/public/forms' })
  await app.register(contactRoutes, { prefix: '/api/contacts' })
  await app.register(accountRoutes, { prefix: '/api/accounts' })
  await app.register(pipelineRoutes, { prefix: '/api/pipelines' })
  await app.register(dealRoutes,     { prefix: '/api/deals'      })
  await app.register(activityRoutes,    { prefix: '/api/activities'    })
  await app.register(taskRoutes,        { prefix: '/api/tasks'         })
  await app.register(notificationRoutes,{ prefix: '/api/notifications' })
  await app.register(dashboardRoutes,   { prefix: '/api/dashboard'     })
  await app.register(aiRoutes,          { prefix: '/api/ai'            })
  await app.register(settingsRoutes,    { prefix: '/api/settings'       })

  // Start background jobs
  startOverdueCron()

  // Public embed routes (no auth, CORS *)
  await app.register(publicRoutes, { prefix: '/public' })
  await app.register(embedRoutes)           // serves GET /embed.js at root level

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
