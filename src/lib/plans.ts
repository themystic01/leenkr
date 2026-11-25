import type { Plan } from '../auth'

export const PLAN_LABELS: Record<Plan, string> = {
  free: 'Free',
  pro: 'Pro',
  creator: 'Creator',
}

/** What each plan may hold. `null` means no limit. These mirror account_plan(). */
export const PLAN_LIMITS: Record<Plan, { products: number; links: number | null }> = {
  free: { products: 6, links: 10 },
  pro: { products: 10, links: null },
  creator: { products: 50, links: null },
}

/** Only Pro and Creator take payment on Leenkr; Free links out instead. */
export function canSellDirectly(plan: Plan) {
  return plan !== 'free'
}
