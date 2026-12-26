export type NotificationPermissionState = NotificationPermission | 'unsupported'

export function notificationPermission(): NotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported'
  return Notification.permission
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported'
  try {
    return await Notification.requestPermission()
  } catch {
    return Notification.permission
  }
}

let workerRegistered = false

export function registerNotificationWorker(): void {
  if (workerRegistered || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  workerRegistered = true
  void navigator.serviceWorker.register('/sw.js').catch(() => {
    // Without a worker, desktop notifications still work; Android falls back to sound.
  })
}

type NotifyOptions = {
  body: string
  tag: string
  url?: string
}

export async function showSystemNotification(title: string, options: NotifyOptions): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false
  if (Notification.permission !== 'granted') return false
  const data = { url: options.url ?? '/#/live' }
  try {
    const notification = new Notification(title, { body: options.body, tag: options.tag, data })
    notification.onclick = () => {
      try {
        window.focus()
        if (data.url) window.location.hash = data.url.replace(/^.*#/, '#')
        notification.close()
      } catch {
        // Ignore; focus can be blocked.
      }
    }
    return true
  } catch {
    // Android Chrome only allows notifications through the service worker registration.
  }
  try {
    const registration = await navigator.serviceWorker?.ready
    if (!registration) return false
    await registration.showNotification(title, { body: options.body, tag: options.tag, data })
    return true
  } catch {
    return false
  }
}
