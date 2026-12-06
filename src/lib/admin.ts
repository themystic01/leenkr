import { useEffect, useState } from 'react'
import { useSession } from '../auth'
import { backend } from './supabase'

/**
 * Operator console data. Every call lands on a security-definer RPC that checks
 * admin_users server-side, so the browser holds no service key and the checks
 * here only shape the UI.
 */

export type AdminStats = {
  creators: number
  pages: number
  live: number
  draft: number
  suspended: number
  verified: number
  products: number
}

export type AdminPageRow = {
  id: string
  username: string
  name: string | null
  ownerId: string
  ownerEmail: string | null
  published: boolean
  verified: boolean
  suspendedAt: string | null
  suspendedReason: string | null
  createdAt: string
  products: number
}

export type AdminList<T> = { total: number; rows: T[] }

export function when(iso: string | null) {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

function friendly(message: string) {
  if (/forbidden/i.test(message)) return 'You don’t have access.'
  if (/not_found/i.test(message)) return 'That record no longer exists.'
  if (/invalid_status/i.test(message)) return 'That status isn’t allowed.'
  if (/no backend/i.test(message)) return 'The backend isn’t configured.'
  return message
}

async function rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const db = backend
  if (!db) throw new Error('No backend configured.')
  const { data, error } = await db.rpc(name, args)
  if (error) throw new Error(friendly(error.message))
  return data as T
}

export const fetchAdminMe = () => rpc<boolean>('admin_me')

export const adminStats = () => rpc<AdminStats>('admin_stats')

export function listAdminPages(
  params: { search?: string; state?: string; limit?: number; offset?: number } = {},
) {
  return rpc<AdminList<AdminPageRow>>('admin_pages', {
    p_search: params.search?.trim() || null,
    p_state: params.state ?? 'all',
    p_limit: params.limit ?? 20,
    p_offset: params.offset ?? 0,
  })
}

export function setAdminPage(
  id: string,
  input: { published?: boolean; verified?: boolean; suspend?: boolean; reason?: string },
) {
  return rpc<{ ok: true }>('admin_set_page', {
    p_page: id,
    p_published: input.published ?? null,
    p_verified: input.verified ?? null,
    p_suspend: input.suspend ?? null,
    p_reason: input.reason ?? null,
  })
}

/** Resolves admin_users membership once per signed-in account. */
export function useIsAdmin() {
  const { session } = useSession()
  const userId = session?.userId ?? null
  const [state, setState] = useState({ ready: false, isAdmin: false })

  useEffect(() => {
    if (!userId) {
      setState({ ready: true, isAdmin: false })
      return
    }
    let alive = true
    setState((current) => ({ ...current, ready: false }))
    fetchAdminMe()
      .then((isAdmin) => {
        if (alive) setState({ ready: true, isAdmin })
      })
      .catch(() => {
        if (alive) setState({ ready: true, isAdmin: false })
      })
    return () => {
      alive = false
    }
  }, [userId])

  return state
}
