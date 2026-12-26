import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import { api, signupFan, startTestApp, sleep, type TestApp } from './helpers'

let t: TestApp

beforeAll(async () => {
  t = await startTestApp()
}, 30_000)

afterAll(async () => {
  await t.bundle.close()
}, 30_000)

type SocketMessage = { msg: Record<string, any>; at: number }

type TestSocket = {
  ws: WebSocket
  messages: SocketMessage[]
  waitFor: (
    predicate: (msg: Record<string, any>, at: number) => boolean,
    timeoutMs?: number,
  ) => Promise<SocketMessage>
  close: () => Promise<void>
}

function openSocket(url: string): Promise<TestSocket> {
  const ws = new WebSocket(url)
  const messages: SocketMessage[] = []
  const waiters = new Set<{
    predicate: (msg: Record<string, any>, at: number) => boolean
    resolve: (entry: SocketMessage) => void
    reject: (err: Error) => void
    timer: NodeJS.Timeout
  }>()

  const socket: TestSocket = {
    ws,
    messages,
    waitFor(predicate, timeoutMs = 6000) {
      const existing = messages.find((entry) => predicate(entry.msg, entry.at))
      if (existing) return Promise.resolve(existing)
      return new Promise<SocketMessage>((resolve, reject) => {
        const waiter = {
          predicate,
          resolve,
          reject,
          timer: setTimeout(() => {
            waiters.delete(waiter)
            reject(new Error('Timed out waiting for WebSocket message'))
          }, timeoutMs),
        }
        waiters.add(waiter)
      })
    },
    close() {
      for (const waiter of waiters) clearTimeout(waiter.timer)
      waiters.clear()
      return new Promise<void>((resolve) => {
        if (ws.readyState === WebSocket.CLOSED) return resolve()
        ws.once('close', () => resolve())
        ws.close()
      })
    },
  }

  ws.on('message', (raw) => {
    let msg: Record<string, any>
    try {
      msg = JSON.parse(String(raw)) as Record<string, any>
    } catch {
      return
    }
    const entry = { msg, at: Date.now() }
    messages.push(entry)
    for (const waiter of Array.from(waiters)) {
      if (waiter.predicate(entry.msg, entry.at)) {
        clearTimeout(waiter.timer)
        waiters.delete(waiter)
        waiter.resolve(entry)
      }
    }
  })

  return new Promise<TestSocket>((resolve, reject) => {
    ws.once('open', () => resolve(socket))
    ws.once('error', (err) => reject(err as Error))
  })
}

async function createRoom(token: string, name: string) {
  const res = await api(t.baseUrl, '/api/rooms', { method: 'POST', token, body: { name } })
  expect(res.status).toBe(201)
  return res.data.room
}

async function roomTicket(code: string, token: string): Promise<string> {
  const res = await api(t.baseUrl, `/api/rooms/${code}/ticket`, { method: 'POST', token })
  expect(res.status).toBe(200)
  return res.data.ticket
}

function roomWsUrl(code: string, ticket: string): string {
  const url = new URL(t.wsUrl)
  url.searchParams.set('room', code)
  url.searchParams.set('ticket', ticket)
  return url.toString()
}

describe('watch party rooms: approval-gated access and private chat', () => {
  it('keeps rooms private until the host approves each request', async () => {
    const host = await signupFan(t.baseUrl, 'Party Host')
    const guest = await signupFan(t.baseUrl, 'Party Guest')
    const stranger = await signupFan(t.baseUrl, 'Party Stranger')

    const anonymousCreate = await api(t.baseUrl, '/api/rooms', { method: 'POST', body: { name: 'No auth' } })
    expect(anonymousCreate.status).toBe(401)

    const room = await createRoom(host.token, 'Sunday watch party')
    expect(room.name).toBe('Sunday watch party')
    expect(room.code).toMatch(/^[A-Za-z0-9_-]{8,32}$/)

    const invalid = await api(t.baseUrl, '/api/rooms/not-a-valid-room-code!!')
    expect(invalid.status).toBe(404)

    const anonymousView = await api(t.baseUrl, `/api/rooms/${room.code}`)
    expect(anonymousView.status).toBe(200)
    expect(anonymousView.data.viewer).toBe('anonymous')
    expect(anonymousView.data.messages).toBeUndefined()
    expect(anonymousView.data.members).toBeUndefined()

    const strangerView = await api(t.baseUrl, `/api/rooms/${room.code}`, { token: stranger.token })
    expect(strangerView.status).toBe(200)
    expect(strangerView.data.viewer).toBe('none')
    expect(strangerView.data.messages).toBeUndefined()
    expect(strangerView.data.members).toBeUndefined()

    const strangerRead = await api(t.baseUrl, `/api/rooms/${room.code}/messages`, { token: stranger.token })
    expect(strangerRead.status).toBe(403)
    expect(strangerRead.data.code).toBe('NOT_A_MEMBER')

    const strangerWrite = await api(t.baseUrl, `/api/rooms/${room.code}/messages`, {
      method: 'POST',
      token: stranger.token,
      body: { text: 'Let me in' },
    })
    expect(strangerWrite.status).toBe(403)

    const request = await api(t.baseUrl, `/api/rooms/${room.code}/request`, { method: 'POST', token: guest.token })
    expect(request.status).toBe(201)
    expect(request.data.viewer).toBe('pending')

    const duplicate = await api(t.baseUrl, `/api/rooms/${room.code}/request`, { method: 'POST', token: guest.token })
    expect(duplicate.status).toBe(200)
    expect(duplicate.data.request.id).toBe(request.data.request.id)

    const pendingView = await api(t.baseUrl, `/api/rooms/${room.code}`, { token: guest.token })
    expect(pendingView.data.viewer).toBe('pending')
    expect(pendingView.data.messages).toBeUndefined()

    const pendingRead = await api(t.baseUrl, `/api/rooms/${room.code}/messages`, { token: guest.token })
    expect(pendingRead.status).toBe(403)

    const hostView = await api(t.baseUrl, `/api/rooms/${room.code}`, { token: host.token })
    expect(hostView.status).toBe(200)
    expect(hostView.data.viewer).toBe('host')
    expect(hostView.data.requests.map((item: any) => item.userId)).toContain(guest.user.id)
    expect(hostView.data.members).toHaveLength(1)

    const selfApprove = await api(
      t.baseUrl,
      `/api/rooms/${room.code}/requests/${request.data.request.id}`,
      { method: 'POST', token: guest.token, body: { action: 'approve' } },
    )
    expect(selfApprove.status).toBe(403)
    expect(selfApprove.data.code).toBe('HOST_ONLY')

    const approve = await api(
      t.baseUrl,
      `/api/rooms/${room.code}/requests/${request.data.request.id}`,
      { method: 'POST', token: host.token, body: { action: 'approve' } },
    )
    expect(approve.status).toBe(200)
    expect(approve.data.request.status).toBe('approved')
    expect(approve.data.member.userId).toBe(guest.user.id)

    const again = await api(
      t.baseUrl,
      `/api/rooms/${room.code}/requests/${request.data.request.id}`,
      { method: 'POST', token: host.token, body: { action: 'decline' } },
    )
    expect(again.status).toBe(409)
    expect(again.data.code).toBe('REQUEST_DECIDED')

    const guestView = await api(t.baseUrl, `/api/rooms/${room.code}`, { token: guest.token })
    expect(guestView.status).toBe(200)
    expect(guestView.data.viewer).toBe('member')
    expect(guestView.data.members).toHaveLength(2)
    expect(guestView.data.requests).toEqual([])

    const message = await api(t.baseUrl, `/api/rooms/${room.code}/messages`, {
      method: 'POST',
      token: guest.token,
      body: { text: 'What a start to the chase!' },
    })
    expect(message.status).toBe(201)
    expect(message.data.message).toMatchObject({ userName: 'Party Guest', text: 'What a start to the chase!' })

    const blocked = await api(t.baseUrl, `/api/rooms/${room.code}/messages`, {
      method: 'POST',
      token: guest.token,
      body: { text: 'you are an idiot' },
    })
    expect(blocked.status).toBe(422)
    expect(blocked.data.code).toBe('MODERATION_BLOCKED')

    const hostMessages = await api(t.baseUrl, `/api/rooms/${room.code}/messages`, { token: host.token })
    expect(hostMessages.status).toBe(200)
    expect(hostMessages.data.messages.some((item: any) => item.id === message.data.message.id)).toBe(true)

    const strangerMessages = await api(t.baseUrl, `/api/rooms/${room.code}/messages`, { token: stranger.token })
    expect(strangerMessages.status).toBe(403)

    const hostLeave = await api(t.baseUrl, `/api/rooms/${room.code}/leave`, { method: 'POST', token: host.token })
    expect(hostLeave.status).toBe(409)
    expect(hostLeave.data.code).toBe('HOST_CANNOT_LEAVE')

    const remove = await api(
      t.baseUrl,
      `/api/rooms/${room.code}/members/${guest.user.id}/remove`,
      { method: 'POST', token: host.token },
    )
    expect(remove.status).toBe(200)

    const removedView = await api(t.baseUrl, `/api/rooms/${room.code}`, { token: guest.token })
    expect(removedView.data.viewer).toBe('declined')

    const removedRead = await api(t.baseUrl, `/api/rooms/${room.code}/messages`, { token: guest.token })
    expect(removedRead.status).toBe(403)

    const requestAgain = await api(t.baseUrl, `/api/rooms/${room.code}/request`, { method: 'POST', token: guest.token })
    expect(requestAgain.status).toBe(201)

    const decline = await api(
      t.baseUrl,
      `/api/rooms/${room.code}/requests/${requestAgain.data.request.id}`,
      { method: 'POST', token: host.token, body: { action: 'decline' } },
    )
    expect(decline.status).toBe(200)
    expect(decline.data.request.status).toBe('declined')

    const declinedView = await api(t.baseUrl, `/api/rooms/${room.code}`, { token: guest.token })
    expect(declinedView.data.viewer).toBe('declined')

    const listed = await api(t.baseUrl, '/api/rooms', { token: host.token })
    expect(listed.status).toBe(200)
    expect(listed.data.rooms.some((item: any) => item.code === room.code && item.role === 'host')).toBe(true)

    const close = await api(t.baseUrl, `/api/rooms/${room.code}/close`, { method: 'POST', token: host.token })
    expect(close.status).toBe(200)
    expect(close.data.closed).toBe(true)

    const closedView = await api(t.baseUrl, `/api/rooms/${room.code}`, { token: host.token })
    expect(closedView.status).toBe(410)
    expect(closedView.data.code).toBe('ROOM_CLOSED')
    expect(closedView.data.room.name).toBe('Sunday watch party')

    const closedRequest = await api(t.baseUrl, `/api/rooms/${room.code}/request`, {
      method: 'POST',
      token: stranger.token,
    })
    expect(closedRequest.status).toBe(410)

    const afterClose = await api(t.baseUrl, '/api/rooms', { token: host.token })
    expect(afterClose.data.rooms.some((item: any) => item.code === room.code)).toBe(false)
  }, 30_000)
})

describe('watch party realtime over WebSockets', () => {
  it('streams host-only requests, member presence and private chat without leaking to the public feed', async () => {
    const host = await signupFan(t.baseUrl, 'Host Live')
    const guest = await signupFan(t.baseUrl, 'Guest Live')
    const room = await createRoom(host.token, 'Realtime room')

    const pendingTicket = await api(t.baseUrl, `/api/rooms/${room.code}/ticket`, { method: 'POST', token: guest.token })
    expect(pendingTicket.status).toBe(403)

    const request = await api(t.baseUrl, `/api/rooms/${room.code}/request`, { method: 'POST', token: guest.token })
    expect(request.status).toBe(201)

    const hostSocket = await openSocket(roomWsUrl(room.code, await roomTicket(room.code, host.token)))
    const hostState = await hostSocket.waitFor((msg) => msg.type === 'room_state', 8000)
    expect(hostState.msg.you.role).toBe('host')
    expect(hostState.msg.requests.map((item: any) => item.userId)).toContain(guest.user.id)
    expect(hostState.msg.room.code).toBe(room.code)

    const approve = await api(
      t.baseUrl,
      `/api/rooms/${room.code}/requests/${request.data.request.id}`,
      { method: 'POST', token: host.token, body: { action: 'approve' } },
    )
    expect(approve.status).toBe(200)
    await hostSocket.waitFor(
      (msg) => msg.type === 'room_member_joined' && msg.member.userId === guest.user.id,
      6000,
    )

    const guestTicket = await roomTicket(room.code, guest.token)
    const guestSocket = await openSocket(roomWsUrl(room.code, guestTicket))
    const guestState = await guestSocket.waitFor((msg) => msg.type === 'room_state', 8000)
    expect(guestState.msg.you.role).toBe('member')
    expect(guestState.msg.requests).toEqual([])
    expect(guestState.msg.onlineUserIds).toContain(guest.user.id)

    await hostSocket.waitFor(
      (msg) =>
        msg.type === 'room_presence' &&
        Array.isArray(msg.onlineUserIds) &&
        msg.onlineUserIds.includes(host.user.id) &&
        msg.onlineUserIds.includes(guest.user.id),
      6000,
    )

    // A public match socket must never receive room frames.
    const matchSocket = await openSocket(`${t.wsUrl}?matchId=demo`)
    await matchSocket.waitFor((msg) => msg.type === 'state' || msg.type === 'synced', 8000)

    const message = await api(t.baseUrl, `/api/rooms/${room.code}/messages`, {
      method: 'POST',
      token: guest.token,
      body: { text: 'Private room only' },
    })
    expect(message.status).toBe(201)

    const hostMessage = await hostSocket.waitFor(
      (msg) => msg.type === 'room_message' && msg.message.id === message.data.message.id,
      6000,
    )
    expect(hostMessage.msg.message.text).toBe('Private room only')
    const guestMessage = await guestSocket.waitFor(
      (msg) => msg.type === 'room_message' && msg.message.id === message.data.message.id,
      6000,
    )
    expect(guestMessage.msg.message.userId).toBe(guest.user.id)
    await sleep(350)
    expect(matchSocket.messages.some((entry) => entry.msg.type === 'room_message')).toBe(false)

    const useOnce = new WebSocket(roomWsUrl(room.code, guestTicket))
    const reusedClose = await new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Reused ticket socket did not close')), 5000)
      useOnce.on('close', (code) => {
        clearTimeout(timer)
        resolve(code)
      })
      useOnce.on('error', () => {
        // close follows
      })
    })
    expect(reusedClose).toBe(4401)

    const remove = await api(
      t.baseUrl,
      `/api/rooms/${room.code}/members/${guest.user.id}/remove`,
      { method: 'POST', token: host.token },
    )
    expect(remove.status).toBe(200)
    await guestSocket.waitFor((msg) => msg.type === 'room_access_revoked', 6000)
    await hostSocket.waitFor(
      (msg) => msg.type === 'room_member_left' && msg.userId === guest.user.id,
      6000,
    )
    const revokedTicket = await api(t.baseUrl, `/api/rooms/${room.code}/ticket`, { method: 'POST', token: guest.token })
    expect(revokedTicket.status).toBe(403)

    const close = await api(t.baseUrl, `/api/rooms/${room.code}/close`, { method: 'POST', token: host.token })
    expect(close.status).toBe(200)
    await hostSocket.waitFor((msg) => msg.type === 'room_closed', 6000)

    await guestSocket.close()
    await hostSocket.close()
    await matchSocket.close()
  }, 45_000)
})
