import { buildApp, type AppBundle } from '../server/app'
import { config } from '../server/config'

export type TestApp = {
  bundle: AppBundle
  baseUrl: string
  wsUrl: string
}

export async function startTestApp(): Promise<TestApp> {
  const bundle = await buildApp({ startSimulator: false, localStep: true })
  const baseUrl = await bundle.app.listen({ port: 0, host: '127.0.0.1' })
  return { bundle, baseUrl, wsUrl: `${baseUrl.replace(/^http/, 'ws')}/ws` }
}

export type ApiResult<T = any> = {
  status: number
  data: T
  headers: Headers
}

export async function api<T = any>(
  baseUrl: string,
  path: string,
  options: { method?: string; token?: string | null; body?: unknown } = {},
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  if (options.token) headers.Authorization = `Bearer ${options.token}`
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  })
  let data: any = null
  try {
    data = await response.json()
  } catch {
    data = null
  }
  return { status: response.status, data: data as T, headers: response.headers }
}

export function uniqueEmail(prefix = 'test'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@krikbuzz.test`
}

export async function signupFan(baseUrl: string, name = 'Test Fan'): Promise<{ token: string; user: any }> {
  const res = await api(baseUrl, '/api/auth/signup', {
    method: 'POST',
    body: { name, email: uniqueEmail('fan'), password: 'Cricket@123' },
  })
  if (res.status !== 201) throw new Error(`signup failed: ${res.status} ${JSON.stringify(res.data)}`)
  return res.data
}

export async function adminLogin(baseUrl: string): Promise<{ token: string; user: any }> {
  const res = await api(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: config.adminEmail, password: config.adminPassword },
  })
  if (res.status !== 200) throw new Error(`admin login failed: ${res.status} ${JSON.stringify(res.data)}`)
  if (res.data?.user?.role !== 'admin') throw new Error('seeded admin account does not have the admin role')
  return res.data
}

export async function stepBall(baseUrl: string, adminToken: string): Promise<void> {
  const res = await api(baseUrl, '/api/matches/demo/simulate', {
    method: 'POST',
    token: adminToken,
    body: { action: 'step' },
  })
  if (res.status !== 200) throw new Error(`step failed: ${res.status} ${JSON.stringify(res.data)}`)
}

export async function getState(baseUrl: string): Promise<any> {
  const res = await api(baseUrl, '/api/matches/demo')
  if (res.status !== 200) throw new Error(`state failed: ${res.status} ${JSON.stringify(res.data)}`)
  return res.data
}

export async function ensureUpcoming(baseUrl: string, adminToken: string, maxSteps = 16): Promise<any> {
  let state = await getState(baseUrl)
  for (let i = 0; i < maxSteps && !state.upcomingOver; i += 1) {
    await stepBall(baseUrl, adminToken)
    state = await getState(baseUrl)
  }
  return state
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
