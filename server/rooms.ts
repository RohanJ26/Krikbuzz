import crypto from 'node:crypto'
import type { PublicUser } from './auth.js'
import { first, query, tx } from './db.js'
import { toIso } from './facts.js'
import { getRedis } from './redis.js'

export const ROOM_CAPACITY = 16
const ROOM_CODE_RE = /^[A-Za-z0-9_-]{8,32}$/
const TICKET_TTL_SECONDS = 90
const TICKET_PREFIX = 'krik:room:ticket:'
const CONSUME_TICKET_LUA = `
local value = redis.call('GET', KEYS[1])
if value then
  redis.call('DEL', KEYS[1])
end
return value
`

export type RoomRow = {
  id: number
  code: string
  match_id: string
  name: string
  host_id: string
  created_at: Date | string
  closed_at: Date | string | null
}

export type RoomMemberRow = {
  room_id: number
  user_id: string
  user_name: string
  role: 'host' | 'member'
  joined_at: Date | string
}

export type RoomRequestRow = {
  id: number
  room_id: number
  user_id: string
  user_name: string
  status: 'pending' | 'approved' | 'declined'
  created_at: Date | string
  decided_at: Date | string | null
}

export type RoomMessageRow = {
  id: number
  room_id: number
  user_id: string
  user_name: string
  text: string
  created_at: Date | string
}

export type RoomTicket = {
  code: string
  userId: string
}

export type DecisionResult =
  | { kind: 'ok'; request: RoomRequestRow; member: RoomMemberRow | null }
  | { kind: 'not_found' }
  | { kind: 'not_pending' }
  | { kind: 'full' }

const memoryTickets = new Map<string, { payload: RoomTicket; expiresAt: number }>()

export function isRoomCode(value: string): boolean {
  return ROOM_CODE_RE.test(value)
}

function generateRoomCode(): string {
  return crypto.randomBytes(9).toString('base64url')
}

export async function getRoomByCode(code: string): Promise<RoomRow | null> {
  return first<RoomRow>('SELECT * FROM rooms WHERE code = $1', [code])
}

export async function getHostName(room: RoomRow): Promise<string> {
  const row = await first<{ name: string }>('SELECT name FROM users WHERE id = $1', [room.host_id])
  return row?.name ?? 'Host'
}

export async function createRoom(host: PublicUser, name: string, matchId: string): Promise<RoomRow> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generateRoomCode()
    try {
      const room = await tx(async (client) => {
        const created = await first<RoomRow>(
          `INSERT INTO rooms (code, match_id, name, host_id)
           VALUES ($1, $2, $3, $4)
           RETURNING *`,
          [code, matchId, name, host.id],
          client,
        )
        if (!created) throw new Error('Failed to create room')
        await client.query(
          `INSERT INTO room_members (room_id, user_id, user_name, role)
           VALUES ($1, $2, $3, 'host')`,
          [created.id, host.id, host.name],
        )
        return created
      })
      return room
    } catch (err) {
      if ((err as { code?: string }).code === '23505') continue
      throw err
    }
  }
  throw new Error('Could not allocate a unique room code')
}

export async function getRoomMember(roomId: number, userId: string): Promise<RoomMemberRow | null> {
  return first<RoomMemberRow>(
    'SELECT room_id, user_id, user_name, role, joined_at FROM room_members WHERE room_id = $1 AND user_id = $2',
    [roomId, userId],
  )
}

export async function listRoomMembers(roomId: number): Promise<RoomMemberRow[]> {
  return query<RoomMemberRow>(
    `SELECT room_id, user_id, user_name, role, joined_at
     FROM room_members
     WHERE room_id = $1
     ORDER BY (role = 'host') DESC, joined_at ASC`,
    [roomId],
  )
}

export async function countRoomMembers(roomId: number): Promise<number> {
  const row = await first<{ count: number }>(
    'SELECT COUNT(*)::int AS count FROM room_members WHERE room_id = $1',
    [roomId],
  )
  return row?.count ?? 0
}

export async function getJoinRequest(roomId: number, userId: string): Promise<RoomRequestRow | null> {
  return first<RoomRequestRow>(
    'SELECT * FROM room_join_requests WHERE room_id = $1 AND user_id = $2',
    [roomId, userId],
  )
}

export async function upsertJoinRequest(
  roomId: number,
  user: PublicUser,
): Promise<{ request: RoomRequestRow; created: boolean }> {
  return tx(async (client) => {
    await client.query('SELECT id FROM rooms WHERE id = $1 FOR UPDATE', [roomId])
    const existing = await first<RoomRequestRow>(
      'SELECT * FROM room_join_requests WHERE room_id = $1 AND user_id = $2',
      [roomId, user.id],
      client,
    )
    if (existing && existing.status === 'pending') {
      return { request: existing, created: false }
    }
    if (existing) {
      const updated = await first<RoomRequestRow>(
        `UPDATE room_join_requests
         SET status = 'pending', user_name = $3, created_at = now(), decided_at = NULL
         WHERE id = $1 AND room_id = $2
         RETURNING *`,
        [existing.id, roomId, user.name],
        client,
      )
      if (!updated) throw new Error('Failed to reopen join request')
      return { request: updated, created: true }
    }
    const inserted = await first<RoomRequestRow>(
      `INSERT INTO room_join_requests (room_id, user_id, user_name)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [roomId, user.id, user.name],
      client,
    )
    if (!inserted) throw new Error('Failed to create join request')
    return { request: inserted, created: true }
  })
}

export async function listPendingRequests(roomId: number): Promise<RoomRequestRow[]> {
  return query<RoomRequestRow>(
    `SELECT * FROM room_join_requests
     WHERE room_id = $1 AND status = 'pending'
     ORDER BY created_at ASC, id ASC`,
    [roomId],
  )
}

export async function decideJoinRequest(
  roomId: number,
  requestId: number,
  action: 'approve' | 'decline',
): Promise<DecisionResult> {
  return tx(async (client) => {
    await client.query('SELECT id FROM rooms WHERE id = $1 FOR UPDATE', [roomId])
    const request = await first<RoomRequestRow>(
      'SELECT * FROM room_join_requests WHERE id = $1 AND room_id = $2 FOR UPDATE',
      [requestId, roomId],
      client,
    )
    if (!request) return { kind: 'not_found' as const }
    if (request.status !== 'pending') return { kind: 'not_pending' as const }

    if (action === 'decline') {
      const updated = await first<RoomRequestRow>(
        `UPDATE room_join_requests
         SET status = 'declined', decided_at = now()
         WHERE id = $1
         RETURNING *`,
        [request.id],
        client,
      )
      if (!updated) throw new Error('Failed to decline request')
      return { kind: 'ok' as const, request: updated, member: null }
    }

    const countRow = await first<{ count: number }>(
      'SELECT COUNT(*)::int AS count FROM room_members WHERE room_id = $1',
      [roomId],
      client,
    )
    if ((countRow?.count ?? 0) >= ROOM_CAPACITY) return { kind: 'full' as const }

    const existingMember = await first<RoomMemberRow>(
      'SELECT * FROM room_members WHERE room_id = $1 AND user_id = $2',
      [roomId, request.user_id],
      client,
    )
    let member = existingMember
    if (!member) {
      const inserted = await first<RoomMemberRow>(
        `INSERT INTO room_members (room_id, user_id, user_name, role)
         VALUES ($1, $2, $3, 'member')
         ON CONFLICT (room_id, user_id) DO UPDATE SET user_name = EXCLUDED.user_name
         RETURNING room_id, user_id, user_name, role, joined_at`,
        [roomId, request.user_id, request.user_name],
        client,
      )
      if (!inserted) throw new Error('Failed to add room member')
      member = inserted
    }
    const updated = await first<RoomRequestRow>(
      `UPDATE room_join_requests
       SET status = 'approved', decided_at = now()
       WHERE id = $1
       RETURNING *`,
      [request.id],
      client,
    )
    if (!updated) throw new Error('Failed to approve request')
    return { kind: 'ok' as const, request: updated, member }
  })
}

export async function removeRoomMember(roomId: number, userId: string): Promise<boolean> {
  return tx(async (client) => {
    const removed = await first<{ user_id: string }>(
      `DELETE FROM room_members
       WHERE room_id = $1 AND user_id = $2 AND role = 'member'
       RETURNING user_id`,
      [roomId, userId],
      client,
    )
    if (!removed) return false
    await client.query(
      `UPDATE room_join_requests
       SET status = 'declined', decided_at = now()
       WHERE room_id = $1 AND user_id = $2`,
      [roomId, userId],
    )
    return true
  })
}

export async function closeRoom(roomId: number): Promise<RoomRow | null> {
  return first<RoomRow>(
    `UPDATE rooms
     SET closed_at = COALESCE(closed_at, now())
     WHERE id = $1
     RETURNING *`,
    [roomId],
  )
}

export async function listRoomMessages(roomId: number, limit = 100): Promise<RoomMessageRow[]> {
  const safeLimit = Math.min(Math.max(1, limit), 200)
  return query<RoomMessageRow>(
    `SELECT * FROM (
       SELECT * FROM room_messages WHERE room_id = $1 ORDER BY id DESC LIMIT $2
     ) recent ORDER BY id ASC`,
    [roomId, safeLimit],
  )
}

export async function insertRoomMessage(roomId: number, user: PublicUser, text: string): Promise<RoomMessageRow> {
  const row = await first<RoomMessageRow>(
    `INSERT INTO room_messages (room_id, user_id, user_name, text)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [roomId, user.id, user.name, text],
  )
  if (!row) throw new Error('Failed to store room message')
  return row
}

export type RoomSummaryRow = RoomRow & {
  host_name: string
  viewer_role: 'host' | 'member'
  member_count: number
  pending_count: number
}

export async function listUserRooms(userId: string): Promise<RoomSummaryRow[]> {
  return query<RoomSummaryRow>(
    `SELECT r.*, host.name AS host_name, me.role AS viewer_role,
            (SELECT COUNT(*)::int FROM room_members rm WHERE rm.room_id = r.id) AS member_count,
            (SELECT COUNT(*)::int FROM room_join_requests rq
              WHERE rq.room_id = r.id AND rq.status = 'pending') AS pending_count
     FROM rooms r
     JOIN room_members me ON me.room_id = r.id AND me.user_id = $1
     JOIN users host ON host.id = r.host_id
     WHERE r.closed_at IS NULL
     ORDER BY r.created_at DESC
     LIMIT 30`,
    [userId],
  )
}

export function publicRoom(room: RoomRow, hostName: string, memberCount: number) {
  return {
    code: room.code,
    name: room.name,
    matchId: room.match_id,
    hostId: room.host_id,
    hostName,
    memberCount,
    capacity: ROOM_CAPACITY,
    createdAt: toIso(room.created_at),
    closed: room.closed_at != null,
  }
}

export function publicRoomMember(row: RoomMemberRow) {
  return {
    userId: row.user_id,
    name: row.user_name,
    role: row.role,
    joinedAt: toIso(row.joined_at),
  }
}

export function publicRequest(row: RoomRequestRow) {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.user_name,
    status: row.status,
    createdAt: toIso(row.created_at),
  }
}

export function publicRoomMessage(row: RoomMessageRow) {
  return {
    id: row.id,
    userId: row.user_id,
    userName: row.user_name,
    text: row.text,
    createdAt: toIso(row.created_at),
  }
}

export function publicRoomSummary(row: RoomSummaryRow) {
  return {
    code: row.code,
    name: row.name,
    hostName: row.host_name,
    role: row.viewer_role,
    memberCount: row.member_count,
    pendingRequests: row.viewer_role === 'host' ? row.pending_count : 0,
    createdAt: toIso(row.created_at),
  }
}

export async function issueRoomTicket(payload: RoomTicket): Promise<{ ticket: string; expiresInSeconds: number }> {
  const ticket = crypto.randomBytes(24).toString('base64url')
  const redis = getRedis()
  if (redis && redis.status === 'ready') {
    try {
      await redis.set(TICKET_PREFIX + ticket, JSON.stringify(payload), 'EX', TICKET_TTL_SECONDS)
      return { ticket, expiresInSeconds: TICKET_TTL_SECONDS }
    } catch (err) {
      console.error(`[rooms] redis ticket store failed, using memory: ${(err as Error).message}`)
    }
  }
  const now = Date.now()
  for (const [key, entry] of memoryTickets) {
    if (entry.expiresAt <= now) memoryTickets.delete(key)
  }
  memoryTickets.set(ticket, { payload, expiresAt: now + TICKET_TTL_SECONDS * 1000 })
  return { ticket, expiresInSeconds: TICKET_TTL_SECONDS }
}

export async function consumeRoomTicket(ticket: string): Promise<RoomTicket | null> {
  if (!ticket || ticket.length > 200) return null
  const redis = getRedis()
  if (redis && redis.status === 'ready') {
    try {
      const raw = await redis.eval(CONSUME_TICKET_LUA, 1, TICKET_PREFIX + ticket)
      if (typeof raw === 'string') {
        try {
          return JSON.parse(raw) as RoomTicket
        } catch {
          return null
        }
      }
    } catch (err) {
      console.error(`[rooms] redis ticket consume failed: ${(err as Error).message}`)
    }
  }
  const entry = memoryTickets.get(ticket)
  if (!entry) return null
  memoryTickets.delete(ticket)
  if (entry.expiresAt <= Date.now()) return null
  return entry.payload
}
