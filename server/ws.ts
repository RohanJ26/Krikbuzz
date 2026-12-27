import type { IncomingMessage, Server as HttpServer } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocket, WebSocketServer } from 'ws'
import type { BusEvent, EventBus } from './bus.js'
import { getBallsSince, getMatchRow } from './facts.js'
import {
  consumeRoomTicket,
  getHostName,
  getRoomByCode,
  getRoomMember,
  listPendingRequests,
  listRoomMembers,
  listRoomMessages,
  publicRequest,
  publicRoom,
  publicRoomMember,
  publicRoomMessage,
  type RoomMemberRow,
} from './rooms.js'
import { buildState, serializeBall } from './state.js'

type Client = {
  ws: WebSocket
  matchId: string
  alive: boolean
  replaying: boolean
  buffer: string[]
  lastSentSeq: number
}

type RoomClient = {
  ws: WebSocket
  roomCode: string
  roomId: number
  userId: string
  userName: string
  role: 'host' | 'member'
  alive: boolean
  lastTypingAt: number
}

const MAX_BUFFERED_BYTES = 4 * 1024 * 1024
const PING_INTERVAL_MS = 25_000
const TYPING_THROTTLE_MS = 1500

export class WsHub {
  private wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 })
  private rooms = new Map<string, Set<Client>>()
  private partyRooms = new Map<string, Set<RoomClient>>()
  private unsubscribe: (() => void) | null = null
  private pingTimer: NodeJS.Timeout | null = null
  private closed = false

  constructor(private bus: EventBus) {}

  async start(server: HttpServer): Promise<void> {
    server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      let pathname = ''
      try {
        pathname = new URL(req.url ?? '/', 'http://localhost').pathname
      } catch {
        socket.destroy()
        return
      }
      if (pathname !== '/ws') {
        socket.destroy()
        return
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        void this.onConnection(ws, req).catch((err) => {
          console.error('[ws] connection failed:', (err as Error).message)
          try {
            ws.close(1011, 'Server error')
          } catch {
            // Socket already closed.
          }
        })
      })
    })

    this.unsubscribe = this.bus.subscribe((event) => this.fanout(event))

    this.pingTimer = setInterval(() => {
      const sweep = (ws: WebSocket, alive: boolean, markDead: () => void) => {
        if (!alive) {
          try {
            ws.terminate()
          } catch {
            // Ignore.
          }
          return
        }
        markDead()
        try {
          ws.ping()
        } catch {
          // Ignore.
        }
      }
      for (const room of this.rooms.values()) {
        for (const client of room) {
          sweep(client.ws, client.alive, () => {
            client.alive = false
          })
        }
      }
      for (const party of this.partyRooms.values()) {
        for (const client of party) {
          sweep(client.ws, client.alive, () => {
            client.alive = false
          })
        }
      }
    }, PING_INTERVAL_MS)
    this.pingTimer.unref?.()
  }

  private rawSend(ws: WebSocket, frame: string): void {
    if (ws.readyState === WebSocket.OPEN) ws.send(frame)
  }

  private sendJson(ws: WebSocket, payload: unknown): void {
    this.rawSend(ws, JSON.stringify(payload))
  }

  private async onConnection(ws: WebSocket, req: IncomingMessage): Promise<void> {
    let url: URL
    try {
      url = new URL(req.url ?? '/ws', 'http://localhost')
    } catch {
      ws.close(1008, 'Bad request')
      return
    }

    if (url.searchParams.get('room') != null) {
      await this.onRoomConnection(ws, url)
      return
    }

    const matchId = url.searchParams.get('matchId') || 'demo'
    const sinceRaw = url.searchParams.get('since') ?? url.searchParams.get('lastSeq')
    const since = sinceRaw != null && /^\d{1,12}$/.test(sinceRaw) ? Number(sinceRaw) : null

    const match = await getMatchRow(matchId).catch(() => null)
    if (!match) {
      this.sendJson(ws, { type: 'error', error: 'Unknown match' })
      ws.close(4404, 'Unknown match')
      return
    }

    const client: Client = {
      ws,
      matchId,
      alive: true,
      replaying: since != null,
      buffer: [],
      lastSentSeq: since ?? -1,
    }

    let room = this.rooms.get(matchId)
    if (!room) {
      room = new Set()
      this.rooms.set(matchId, room)
    }
    room.add(client)

    ws.on('pong', () => {
      client.alive = true
    })

    ws.on('message', (raw) => {
      try {
        const message = JSON.parse(String(raw)) as { type?: string }
        if (message?.type === 'ping') this.sendJson(ws, { type: 'pong', t: Date.now() })
      } catch {
        // Ignore malformed client frames.
      }
    })

    ws.on('close', () => {
      const currentRoom = this.rooms.get(matchId)
      currentRoom?.delete(client)
      if (currentRoom && currentRoom.size === 0) this.rooms.delete(matchId)
    })
    ws.on('error', () => {
      try {
        ws.terminate()
      } catch {
        // Ignore.
      }
    })

    // Snapshot first so the client can render immediately.
    try {
      const state = await buildState(matchId)
      if (state) this.sendJson(ws, { ...state, since })
    } catch (err) {
      console.error('[ws] failed to build state:', (err as Error).message)
    }

    if (since != null) {
      try {
        const rows = await getBallsSince(matchId, since, 2000)
        for (const row of rows) {
          if (row.seq <= client.lastSentSeq) continue
          client.lastSentSeq = row.seq
          this.rawSend(ws, JSON.stringify(serializeBall(row)))
        }
      } catch (err) {
        console.error('[ws] replay failed:', (err as Error).message)
      }
    }

    client.replaying = false
    const buffered = client.buffer
    client.buffer = []
    for (const frame of buffered) {
      let seq: number | null = null
      try {
        const parsed = JSON.parse(frame) as { type?: string; seq?: unknown }
        if (parsed.type === 'ball' && typeof parsed.seq === 'number') seq = parsed.seq
      } catch {
        // Keep non-JSON frames impossible; send anyway.
      }
      if (seq != null) {
        if (seq <= client.lastSentSeq) continue
        client.lastSentSeq = seq
      }
      this.rawSend(ws, frame)
    }

    this.sendJson(ws, { type: 'synced', matchId, lastSeq: client.lastSentSeq })
  }

  private async onRoomConnection(ws: WebSocket, url: URL): Promise<void> {
    const code = url.searchParams.get('room') ?? ''
    const ticket = url.searchParams.get('ticket') ?? ''
    if (!code || !ticket) {
      this.sendJson(ws, { type: 'room_error', code: 'INVALID_TICKET', error: 'Missing room credentials' })
      ws.close(4401, 'Unauthorized')
      return
    }

    const ticketPayload = await consumeRoomTicket(ticket).catch(() => null)
    if (!ticketPayload || ticketPayload.code !== code) {
      this.sendJson(ws, { type: 'room_error', code: 'INVALID_TICKET', error: 'Your room session expired' })
      ws.close(4401, 'Invalid ticket')
      return
    }

    const room = await getRoomByCode(code).catch(() => null)
    if (!room) {
      this.sendJson(ws, { type: 'room_error', code: 'ROOM_NOT_FOUND', error: 'Room not found' })
      ws.close(4404, 'Room not found')
      return
    }
    if (room.closed_at) {
      this.sendJson(ws, { type: 'room_closed' })
      ws.close(4410, 'Room closed')
      return
    }

    const member = await getRoomMember(room.id, ticketPayload.userId).catch(() => null)
    if (!member) {
      this.sendJson(ws, { type: 'room_error', code: 'NOT_A_MEMBER', error: 'You have not been admitted to this room' })
      ws.close(4403, 'Not a member')
      return
    }

    const client: RoomClient = {
      ws,
      roomCode: code,
      roomId: room.id,
      userId: member.user_id,
      userName: member.user_name,
      role: member.role,
      alive: true,
      lastTypingAt: 0,
    }

    let party = this.partyRooms.get(code)
    if (!party) {
      party = new Set()
      this.partyRooms.set(code, party)
    }
    party.add(client)

    ws.on('pong', () => {
      client.alive = true
    })

    ws.on('message', (raw) => {
      try {
        const message = JSON.parse(String(raw)) as { type?: string }
        if (message?.type === 'ping') {
          this.sendJson(ws, { type: 'pong', t: Date.now() })
          return
        }
        if (message?.type === 'typing') {
          const now = Date.now()
          if (now - client.lastTypingAt < TYPING_THROTTLE_MS) return
          client.lastTypingAt = now
          this.sendRoomFrame(
            code,
            { type: 'room_typing', user: { id: client.userId, name: client.userName } },
            (other) => other !== client,
          )
        }
      } catch {
        // Ignore malformed client frames.
      }
    })

    ws.on('close', () => {
      const current = this.partyRooms.get(code)
      current?.delete(client)
      if (current && current.size === 0) this.partyRooms.delete(code)
      this.broadcastPresence(code)
    })
    ws.on('error', () => {
      try {
        ws.terminate()
      } catch {
        // Ignore.
      }
    })

    try {
      const [members, messages, requests, hostName] = await Promise.all([
        listRoomMembers(room.id),
        listRoomMessages(room.id, 100),
        member.role === 'host' ? listPendingRequests(room.id) : Promise.resolve([]),
        getHostName(room),
      ])
      if (ws.readyState === WebSocket.OPEN) {
        this.sendJson(ws, {
          type: 'room_state',
          room: publicRoom(room, hostName, members.length),
          you: { userId: member.user_id, role: member.role },
          members: (members as RoomMemberRow[]).map(publicRoomMember),
          onlineUserIds: this.onlineUserIds(code),
          messages: messages.map(publicRoomMessage),
          requests: member.role === 'host' ? requests.map(publicRequest) : [],
        })
      }
    } catch (err) {
      console.error('[ws] failed to build room state:', (err as Error).message)
    }

    this.broadcastPresence(code)
  }

  private onlineUserIds(roomCode: string): string[] {
    const party = this.partyRooms.get(roomCode)
    if (!party) return []
    return Array.from(new Set(Array.from(party).map((client) => client.userId)))
  }

  private sendRoomFrame(roomCode: string, payload: unknown, filter?: (client: RoomClient) => boolean): void {
    const party = this.partyRooms.get(roomCode)
    if (!party || party.size === 0) return
    const frame = JSON.stringify(payload)
    for (const client of Array.from(party)) {
      if (filter && !filter(client)) continue
      if (client.ws.readyState !== WebSocket.OPEN) continue
      if (client.ws.bufferedAmount > MAX_BUFFERED_BYTES) {
        try {
          client.ws.terminate()
        } catch {
          // Ignore.
        }
        continue
      }
      try {
        client.ws.send(frame)
      } catch {
        // Ignore; close handler cleans up.
      }
    }
  }

  private broadcastPresence(roomCode: string): void {
    if (this.closed) return
    this.sendRoomFrame(roomCode, { type: 'room_presence', onlineUserIds: this.onlineUserIds(roomCode) })
  }

  private fanout(event: BusEvent): void {
    if (event.type === 'room') {
      this.fanoutRoom(event)
      return
    }

    const matchId = typeof event.matchId === 'string' ? event.matchId : 'demo'
    const room = this.rooms.get(matchId)
    if (!room || room.size === 0) return

    const frame = JSON.stringify(event)
    const seq = event.type === 'ball' && typeof event.seq === 'number' ? event.seq : null

    for (const client of Array.from(room)) {
      if (client.replaying) {
        client.buffer.push(frame)
        continue
      }
      if (seq != null) {
        if (seq <= client.lastSentSeq) continue
        client.lastSentSeq = seq
      }
      if (client.ws.readyState !== WebSocket.OPEN) continue
      if (client.ws.bufferedAmount > MAX_BUFFERED_BYTES) {
        try {
          client.ws.terminate()
        } catch {
          // Ignore.
        }
        continue
      }
      try {
        client.ws.send(frame)
      } catch {
        // Ignore; close handler cleans up.
      }
    }
  }

  private fanoutRoom(event: BusEvent): void {
    const roomCode = typeof event.roomCode === 'string' ? event.roomCode : null
    const payload = event.event
    if (!roomCode || !payload || typeof payload !== 'object') return
    const inner = payload as { type?: string; [key: string]: unknown }
    const hostOnly = event.hostOnly === true
    const targetUserId = typeof event.targetUserId === 'string' ? event.targetUserId : null

    this.sendRoomFrame(roomCode, inner, (client) => {
      if (hostOnly && client.role !== 'host') return false
      if (targetUserId && client.userId !== targetUserId) return false
      return true
    })

    if (inner.type === 'room_access_revoked' && targetUserId) {
      for (const client of Array.from(this.partyRooms.get(roomCode) ?? [])) {
        if (client.userId === targetUserId) {
          try {
            client.ws.close(4403, 'Access revoked')
          } catch {
            // Ignore.
          }
        }
      }
    }
    if (inner.type === 'room_closed') {
      for (const client of Array.from(this.partyRooms.get(roomCode) ?? [])) {
        try {
          client.ws.close(4410, 'Room closed')
        } catch {
          // Ignore.
        }
      }
    }
  }

  getClientCount(): number {
    let count = 0
    for (const room of this.rooms.values()) count += room.size
    return count
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    if (this.pingTimer) clearInterval(this.pingTimer)
    this.unsubscribe?.()
    for (const room of this.rooms.values()) {
      for (const client of room) {
        try {
          client.ws.terminate()
        } catch {
          // Ignore.
        }
      }
    }
    for (const party of this.partyRooms.values()) {
      for (const client of party) {
        try {
          client.ws.terminate()
        } catch {
          // Ignore.
        }
      }
    }
    this.rooms.clear()
    this.partyRooms.clear()
    await new Promise<void>((resolve) => this.wss.close(() => resolve()))
  }
}
