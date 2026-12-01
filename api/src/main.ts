import { env } from './config/env'
import { createApp } from './http/app'
import { attachmentRepository } from './repositories/attachment-repository'
import { healthRepository } from './repositories/health-repository'
import { replyRepository } from './repositories/reply-repository'
import { ticketRepository } from './repositories/ticket-repository'
import { userRepository } from './repositories/user-repository'
import { AttachmentService } from './services/attachment-service'
import { AuthService } from './services/auth-service'
import { HealthService } from './services/health-service'
import { StatsService } from './services/stats-service'
import { SuggestReplyService } from './services/suggest-reply-service'
import { TicketService } from './services/ticket-service'

const healthService = new HealthService(healthRepository)
const authService = new AuthService(userRepository)
const ticketService = new TicketService(ticketRepository, replyRepository)
const attachmentService = new AttachmentService(attachmentRepository, ticketService)
const statsService = new StatsService(ticketRepository)
const suggestReplyService = new SuggestReplyService(ticketService, userRepository)

const app = createApp({
  healthService,
  authService,
  ticketService,
  attachmentService,
  statsService,
  suggestReplyService,
})

app.listen(env.PORT, () => {
  console.log(`API rodando em http://localhost:${env.PORT}`)
})
