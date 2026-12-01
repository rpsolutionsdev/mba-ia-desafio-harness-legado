import express from 'express'
import cors from 'cors'
import { env } from '../config/env'
import { AttachmentService } from '../services/attachment-service'
import { AuthService } from '../services/auth-service'
import { HealthService } from '../services/health-service'
import { StatsService } from '../services/stats-service'
import { SuggestReplyService } from '../services/suggest-reply-service'
import { TicketService } from '../services/ticket-service'
import { createHealthRouter } from './routes/health'
import { createAuthRouter } from './routes/auth'
import { createTicketsRouter } from './routes/tickets'
import { createAttachmentsRouter } from './routes/attachments'
import { createStatsRouter } from './routes/stats'
import { errorHandler, notFoundHandler } from './errors'

interface AppServices {
  healthService: HealthService
  authService: AuthService
  ticketService: TicketService
  attachmentService: AttachmentService
  statsService: StatsService
  suggestReplyService: SuggestReplyService
}

export function createApp(services: AppServices) {
  const app = express()

  const corsOrigins = Array.from(
    new Set([
      env.CORS_ORIGIN,
      env.CORS_ORIGIN.replace('://localhost:', '://127.0.0.1:'),
      env.CORS_ORIGIN.replace('://127.0.0.1:', '://localhost:'),
    ]),
  )

  app.use(cors({ origin: corsOrigins }))
  app.use(express.json())

  app.use('/api/health', createHealthRouter(services.healthService))
  app.use('/api/auth', createAuthRouter(services.authService))
  app.use(
    '/api/tickets',
    createTicketsRouter(services.ticketService, services.attachmentService, services.suggestReplyService),
  )
  app.use('/api/attachments', createAttachmentsRouter(services.attachmentService))
  app.use('/api/stats', createStatsRouter(services.statsService))

  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
