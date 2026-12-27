import crypto from 'node:crypto'
import { config } from './config.js'

export type UserRole = 'fan' | 'admin'

export type PublicUser = {
  id: string
  email: string
  name: string
  role: UserRole
}

export type TokenPayload = {
  sub: string
  email: string
  name: string
  role: UserRole
  iat: number
  exp: number
}

const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 } as const

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16)
  const derived = crypto.scryptSync(password, salt, 64, SCRYPT_OPTIONS)
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$')
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false
  try {
    const salt = Buffer.from(parts[1], 'hex')
    const expected = Buffer.from(parts[2], 'hex')
    const derived = crypto.scryptSync(password, salt, expected.length, SCRYPT_OPTIONS)
    return expected.length === derived.length && crypto.timingSafeEqual(expected, derived)
  } catch {
    return false
  }
}

function sign(data: string): string {
  return crypto.createHmac('sha256', config.authSecret).update(data).digest('base64url')
}

export function signToken(user: PublicUser, now = Math.floor(Date.now() / 1000)): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
  const payload: TokenPayload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    iat: now,
    exp: now + config.tokenTtlSeconds,
  }
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const unsigned = `${header}.${body}`
  return `${unsigned}.${sign(unsigned)}`
}

export function verifyToken(token: string, now = Math.floor(Date.now() / 1000)): TokenPayload | null {
  if (!token || token.length > 4096) return null
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [header, body, signature] = parts
  const expected = Buffer.from(sign(`${header}.${body}`))
  const received = Buffer.from(signature)
  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) return null
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenPayload
    if (!payload || typeof payload.sub !== 'string' || typeof payload.exp !== 'number') return null
    if (payload.exp <= now) return null
    if (payload.role !== 'fan' && payload.role !== 'admin') return null
    return payload
  } catch {
    return null
  }
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}
