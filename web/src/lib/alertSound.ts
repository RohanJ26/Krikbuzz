export type AlertSound = 'four' | 'six' | 'wicket' | 'message'

type AudioContextCtor = typeof AudioContext

let audioContext: AudioContext | null = null

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const ctor: AudioContextCtor | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext
  if (!ctor) return null
  if (!audioContext) {
    try {
      audioContext = new ctor()
    } catch {
      return null
    }
  }
  return audioContext
}

export function unlockAlertAudio(): void {
  const ctx = getContext()
  if (!ctx) return
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined)
}

function note(
  ctx: AudioContext,
  frequency: number,
  start: number,
  duration: number,
  type: OscillatorType,
  peak: number,
): void {
  const oscillator = ctx.createOscillator()
  const gain = ctx.createGain()
  oscillator.type = type
  oscillator.frequency.setValueAtTime(frequency, start)
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(peak, start + 0.015)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
  oscillator.connect(gain)
  gain.connect(ctx.destination)
  oscillator.start(start)
  oscillator.stop(start + duration + 0.03)
}

export function playAlertSound(kind: AlertSound): void {
  const ctx = getContext()
  if (!ctx) return

  const play = () => {
    try {
      const now = ctx.currentTime + 0.02
      if (kind === 'four') {
        note(ctx, 659.25, now, 0.11, 'triangle', 0.085)
        note(ctx, 880, now + 0.095, 0.16, 'triangle', 0.085)
      } else if (kind === 'six') {
        ;[523.25, 659.25, 783.99, 1046.5].forEach((frequency, index) => {
          note(ctx, frequency, now + index * 0.075, 0.16, 'sine', 0.095)
        })
      } else if (kind === 'wicket') {
        ;[392, 311.13, 220].forEach((frequency, index) => {
          note(ctx, frequency, now + index * 0.13, 0.24, 'sawtooth', 0.05)
        })
      } else {
        note(ctx, 783.99, now, 0.09, 'sine', 0.075)
        note(ctx, 987.77, now + 0.085, 0.15, 'sine', 0.075)
      }
    } catch {
      // Sound is best-effort; alerts still show when audio is blocked.
    }
  }

  if (ctx.state === 'suspended') {
    ctx
      .resume()
      .then(play)
      .catch(() => undefined)
  } else {
    play()
  }
}
