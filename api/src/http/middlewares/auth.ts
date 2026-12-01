import { NextFunction, Request, Response } from 'express'
import jwt from 'jsonwebtoken'
import { env } from '../../config/env'
import { CurrentUser, Role } from '../../domain/ticket'
import { HttpError } from '../errors'

const secret = env.JWT_SECRET

export interface AuthenticatedRequest extends Request {
  user?: CurrentUser
}

function isRole(value: unknown): value is Role {
  return value === 'customer' || value === 'agent' || value === 'admin'
}

export function signToken(user: { id: string; role: Role }) {
  return jwt.sign({ sub: user.id, role: user.role }, secret, { expiresIn: '8h' })
}

export function getAuthUser(req: AuthenticatedRequest): CurrentUser {
  if (!req.user) {
    throw new HttpError(401, 'unauthorized', 'Token ausente')
  }
  return req.user
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'unauthorized', message: 'Token ausente' })
  }
  try {
    const payload = jwt.verify(header.slice(7), secret)
    if (typeof payload !== 'object' || payload === null || typeof payload.sub !== 'string' || !isRole(payload.role)) {
      return res.status(401).json({ error: 'unauthorized', message: 'Token inválido' })
    }
    req.user = { id: payload.sub, role: payload.role }
    next()
  } catch {
    return res.status(401).json({ error: 'unauthorized', message: 'Token inválido' })
  }
}

export function requireRole(...roles: Role[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const user = req.user
    if (!user || !roles.includes(user.role)) {
      return res.status(403).json({ error: 'forbidden', message: 'Sem permissão' })
    }
    next()
  }
}
