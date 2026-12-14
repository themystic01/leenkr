// Handles are lowercase letters, numbers, dashes and underscores, 3–24 long.
// Typed or pasted input is cleaned the same way everywhere so a handle claimed
// on the marketing hero arrives at onboarding unchanged.
export const MAX_HANDLE = 24

export function cleanHandle(value: string | null | undefined) {
  return (value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '')
    .slice(0, MAX_HANDLE)
}

// The brand word is off limits anywhere in a handle, in any case. Dashes and
// underscores are dropped before the test, so a handle that reads as the brand
// word when you say it out loud is refused too. This is a rule, not a list of
// names: any handle the test finds is refused.
export const BRAND_WORD = 'leenkr'

// Studio routes take priority over a handle at the same path. The database
// holds the same list in reserved_handles, and a trigger there refuses these
// names.
export const RESERVED_HANDLES = new Set([
  'login',
  'signup',
  'onboarding',
  'dashboard',
  'pricing',
  'home',
  'p',
  'profile',
  'products',
  'links',
  'connect',
  'settings',
  'analytics',
  'insight',
  'tools',
  'verify',
])

export function containsBrandWord(value: string) {
  return cleanHandle(value).replace(/[^a-z0-9]/g, '').includes(BRAND_WORD)
}

export function isReservedHandle(value: string) {
  const handle = cleanHandle(value)
  return containsBrandWord(handle) || RESERVED_HANDLES.has(handle)
}
