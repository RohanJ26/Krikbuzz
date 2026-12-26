import { describe, expect, it } from 'vitest'
import { hashPassword, normalizeEmail, signToken, verifyPassword, verifyToken, type PublicUser } from '../server/auth'
import { normalizeForMatching, ruleModeration } from '../server/moderation'

const fan: PublicUser = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'fan@example.com',
  name: 'Fan',
  role: 'fan',
}

describe('password hashing and tokens', () => {
  it('hashes and verifies passwords without storing the plain text', () => {
    const hash = hashPassword('Cricket@123')
    expect(hash).not.toContain('Cricket@123')
    expect(hash.startsWith('scrypt$')).toBe(true)
    expect(verifyPassword('Cricket@123', hash)).toBe(true)
    expect(verifyPassword('cricket@123', hash)).toBe(false)
    expect(verifyPassword('Cricket@123', 'not-a-hash')).toBe(false)
  })

  it('signs and verifies JWT-style bearer tokens', () => {
    const now = 1_700_000_000
    const token = signToken(fan, now)
    const payload = verifyToken(token, now + 10)
    expect(payload).toMatchObject({ sub: fan.id, email: fan.email, role: 'fan' })
    expect(verifyToken(token, now + 60 * 60 * 24 * 8)).toBeNull()
  })

  it('rejects tampered tokens', () => {
    const token = signToken(fan)
    const [header, body, signature] = token.split('.')
    const forgedBody = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), role: 'admin' })).toString('base64url')
    expect(verifyToken(`${header}.${forgedBody}.${signature}`)).toBeNull()
    expect(verifyToken(`${header}.${body}.x${signature.slice(1)}`)).toBeNull()
    expect(verifyToken('not-a-token')).toBeNull()
    expect(verifyToken('')).toBeNull()
  })

  it('normalizes emails for lookups', () => {
    expect(normalizeEmail('  Fan@Example.COM ')).toBe('fan@example.com')
  })
})

describe('rule-based moderation layer', () => {
  it('allows ordinary fan messages', () => {
    for (const message of [
      "Let's go Meteors!",
      'What an over, 14 runs off it',
      'That six was huge',
      'Great bowling by Lakshan Roy',
    ]) {
      expect(ruleModeration(message)).toEqual({ allowed: true, category: 'ok' })
    }
  })

  it('blocks insults, threats, abuse and personal information', () => {
    expect(ruleModeration('you are an idiot')).toMatchObject({ allowed: false, category: 'abuse' })
    expect(ruleModeration('this guy is useless')).toMatchObject({ allowed: false, category: 'abuse' })
    expect(ruleModeration('I will find you after the match')).toMatchObject({ allowed: false, category: 'threat' })
    expect(ruleModeration('reach me at fan@example.com')).toMatchObject({ allowed: false, category: 'personal-info' })
    expect(ruleModeration('visit https://spam.example.com now')).toMatchObject({ allowed: false, category: 'spam' })
    expect(ruleModeration('you are a f.u.c.k.i.n.g clown')).toMatchObject({ allowed: false, category: 'abuse' })
  })

  it('normalizes leetspeak before matching', () => {
    expect(ruleModeration('sh1t shot')).toMatchObject({ allowed: false, category: 'abuse' })
    expect(normalizeForMatching('Sh1t!')).toBe('shit')
  })
})
