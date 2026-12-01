import { Router } from 'express'
import multer from 'multer'
import { ReplyWithAuthor, Ticket } from '../../domain/ticket'
import { AttachmentService } from '../../services/attachment-service'
import { SuggestReplyService } from '../../services/suggest-reply-service'
import { TicketService } from '../../services/ticket-service'
import { asyncHandler } from '../errors'
import { AuthenticatedRequest, getAuthUser, requireAuth } from '../middlewares/auth'

function toTicketJson(t: Ticket) {
  return {
    id: t.id,
    title: t.title,
    description: t.description,
    status: t.status,
    category: t.category,
    priority: t.priority,
    triageStatus: t.triageStatus,
    customerId: t.customerId,
    assigneeId: t.assigneeId,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  }
}

function toReplyJson(r: ReplyWithAuthor) {
  return {
    id: r.id,
    ticketId: r.ticketId,
    authorId: r.authorId,
    body: r.body,
    createdAt: r.createdAt.toISOString(),
    author: r.author,
  }
}

export function createTicketsRouter(
  ticketService: TicketService,
  attachmentService: AttachmentService,
  suggestReplyService: SuggestReplyService,
) {
  const router = Router()
  const upload = multer({ storage: multer.memoryStorage() })

  router.use(requireAuth)

  router.get(
    '/',
    asyncHandler<AuthenticatedRequest>(async (req, res) => {
      const query = {
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        page: typeof req.query.page === 'string' ? req.query.page : undefined,
      }
      const result = await ticketService.list(getAuthUser(req), query)
      res.json({ ...result, items: result.items.map(toTicketJson) })
    }),
  )

  router.post(
    '/',
    asyncHandler<AuthenticatedRequest>(async (req, res) => {
      const ticket = await ticketService.create(getAuthUser(req), req.body)
      res.status(201).json(toTicketJson(ticket))
    }),
  )

  router.get(
    '/:id',
    asyncHandler<AuthenticatedRequest>(async (req, res) => {
      const ticket = await ticketService.getDetails(getAuthUser(req), req.params.id)
      res.json({
        ...toTicketJson(ticket),
        replies: ticket.replies.map(toReplyJson),
        attachments: ticket.attachments,
      })
    }),
  )

  router.post(
    '/:id/assign',
    asyncHandler<AuthenticatedRequest>(async (req, res) => {
      const ticket = await ticketService.assign(getAuthUser(req), req.params.id)
      res.json(toTicketJson(ticket))
    }),
  )

  router.post(
    '/:id/resolve',
    asyncHandler<AuthenticatedRequest>(async (req, res) => {
      const ticket = await ticketService.resolve(getAuthUser(req), req.params.id)
      res.json(toTicketJson(ticket))
    }),
  )

  router.post(
    '/:id/replies',
    asyncHandler<AuthenticatedRequest>(async (req, res) => {
      const reply = await ticketService.addReply(getAuthUser(req), req.params.id, req.body)
      res.status(201).json(toReplyJson(reply))
    }),
  )

  router.post(
    '/:id/attachments',
    upload.single('file'),
    asyncHandler<AuthenticatedRequest>(async (req, res) => {
      const file = req.file
        ? {
            originalName: req.file.originalname,
            mimeType: req.file.mimetype,
            size: req.file.size,
            buffer: req.file.buffer,
          }
        : undefined
      const attachment = await attachmentService.upload(getAuthUser(req), req.params.id, file)
      res.status(201).json(attachment)
    }),
  )

  router.post(
    '/:id/suggest-reply',
    asyncHandler<AuthenticatedRequest>(async (req, res) => {
      const result = await suggestReplyService.suggest(getAuthUser(req), req.params.id)
      res.json(result)
    }),
  )

  return router
}
