import type { Plan } from '../auth'
import { backend } from './supabase'

export type BillingInterval = 'month' | 'year'
export type PaidPlan = Exclude<Plan, 'free'>

export type PlanOffer = {
  /** billing_plans.code, e.g. pro_monthly */
  code: string
  plan: PaidPlan
  interval: BillingInterval
  amountUsd: number | null
  /** The Gumroad product link, once it exists. */
  permalink: string | null
}

/** Shown when billing_plans is unreachable; checkout stays off without a permalink. */
const FALLBACK: PlanOffer[] = [
  { code: 'pro_monthly', plan: 'pro', interval: 'month', amountUsd: 4, permalink: null },
  { code: 'pro_yearly', plan: 'pro', interval: 'year', amountUsd: 48, permalink: null },
  { code: 'creator_monthly', plan: 'creator', interval: 'month', amountUsd: 9, permalink: null },
  { code: 'creator_yearly', plan: 'creator', interval: 'year', amountUsd: 108, permalink: null },
]

/** Where Gumroad keeps the subscriptions a buyer can manage or cancel. */
export const GUMROAD_LIBRARY_URL = 'https://app.gumroad.com/library'

export function offerCode(plan: PaidPlan, interval: BillingInterval) {
  return `${plan}_${interval}`
}

export async function loadOffers(): Promise<Record<string, PlanOffer>> {
  const offers: Record<string, PlanOffer> = {}
  for (const offer of FALLBACK) offers[offer.code] = offer
  if (!backend) return offers

  const { data } = await backend
    .from('billing_plans')
    .select('code,plan,billing_interval,amount_usd,gumroad_permalink')
    .eq('active', true)

  for (const row of data ?? []) {
    if (row.plan !== 'pro' && row.plan !== 'creator') continue
    if (row.billing_interval !== 'month' && row.billing_interval !== 'year') continue
    offers[row.code] = {
      code: row.code,
      plan: row.plan,
      interval: row.billing_interval,
      amountUsd: row.amount_usd ?? null,
      permalink: row.gumroad_permalink ?? null,
    }
  }
  return offers
}

/**
 * A Gumroad checkout link for one plan. `wanted=true` opens the payment form,
 * `yearly=true` picks the yearly price, and `u=` is ours: Gumroad echoes the
 * link's query parameters back in the ping as url_params.
 */
export function checkoutUrl(
  offer: PlanOffer | undefined,
  buyer: { email?: string; userId?: string } = {},
): string | null {
  if (!offer?.permalink) return null
  const base = /^https?:\/\//i.test(offer.permalink)
    ? offer.permalink
    : `https://${offer.permalink}`
  let url: URL
  try {
    url = new URL(base)
  } catch {
    return null
  }
  url.searchParams.set('wanted', 'true')
  if (offer.interval === 'year') url.searchParams.set('yearly', 'true')
  if (buyer.email) url.searchParams.set('email', buyer.email)
  if (buyer.userId) url.searchParams.set('u', buyer.userId)
  return url.toString()
}
