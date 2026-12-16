// A small client-side cooldown for repeated auth attempts. It stops a person
// or a script from hammering the form from one browser. The real limit must
// also be set in Supabase Auth → Rate Limits, because the API can be called
// without this page.

export type ThrottleRule = { max: number; windowMs: number }

export const SIGN_IN_RULE: ThrottleRule = { max: 5, windowMs: 5 * 60_000 }
export const SIGN_UP_RULE: ThrottleRule = { max: 3, windowMs: 10 * 60_000 }
export const RESET_RULE: ThrottleRule = { max: 3, windowMs: 10 * 60_000 }
export const MFA_RULE: ThrottleRule = { max: 5, windowMs: 5 * 60_000 }

const memory = new Map<string, number[]>()

function storageKey(key: string) {
  return `leenkr.attempts.${key}`
}

function read(key: string): number[] {
  try {
    const raw = localStorage.getItem(storageKey(key))
    if (!raw) return memory.get(key) ?? []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((value) => typeof value === 'number') : []
  } catch {
    return memory.get(key) ?? []
  }
}

function write(key: string, stamps: number[]) {
  memory.set(key, stamps)
  try {
    localStorage.setItem(storageKey(key), JSON.stringify(stamps))
  } catch {
    // Storage blocked — the in-memory list still holds for this visit.
  }
}

function recent(key: string, rule: ThrottleRule): number[] {
  const cutoff = Date.now() - rule.windowMs
  return read(key).filter((stamp) => stamp > cutoff)
}

/** Milliseconds left before another try is allowed, or 0 when allowed now. */
export function blockedFor(key: string, rule: ThrottleRule): number {
  const stamps = recent(key, rule).sort((a, b) => a - b)
  if (stamps.length < rule.max) return 0
  const oldest = stamps[stamps.length - rule.max]
  return Math.max(0, oldest + rule.windowMs - Date.now())
}

export function recordFailure(key: string, rule: ThrottleRule) {
  const stamps = recent(key, rule)
  stamps.push(Date.now())
  write(key, stamps)
}

export function clearAttempts(key: string) {
  write(key, [])
}

export function waitLabel(ms: number): string {
  const seconds = Math.ceil(ms / 1000)
  if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'}`
  const minutes = Math.ceil(seconds / 60)
  return `${minutes} minute${minutes === 1 ? '' : 's'}`
}
