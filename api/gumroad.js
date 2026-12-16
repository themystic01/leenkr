// Gumroad ping receiver.
//
// Gumroad posts a form-encoded sale when someone buys a membership, and once
// per renewal. This function finds the account and writes the subscription, so
// the browser never decides a plan.
//
// Setup: point Gumroad's ping at
//   https://<your-domain>/api/gumroad?secret=<GUMROAD_PING_SECRET>
// Pings are not signed, so the secret in the URL is the gate. GUMROAD_ACCESS_TOKEN
// is required: every sale is read back from the Gumroad API and that copy is
// what gets stored, so a forged ping cannot grant a plan. Without the token the
// endpoint refuses to grant anything.
//
// The secret sits in a URL (and may land in logs), so keep it long and random.
// The sale readback is what actually protects plans.

import { timingSafeEqual } from 'node:crypto'

const MAX_BODY = 512 * 1024

function readFormBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body
  }
  if (typeof req.body === 'string') return Object.fromEntries(new URLSearchParams(req.body))
  return new Promise((resolve, reject) => {
    let raw = ''
    req.on('data', (chunk) => {
      raw += chunk
      if (raw.length > MAX_BODY) {
        reject(new Error('body too large'))
        req.destroy()
      }
    })
    req.on('end', () => resolve(Object.fromEntries(new URLSearchParams(raw))))
    req.on('error', reject)
  })
}

// Gumroad sends nested values as url_params[u]=..., custom_fields[x]=...
function nest(form) {
  const out = {}
  for (const [key, value] of Object.entries(form)) {
    const match = /^([a-z_]+)\[([^\]]+)\]$/i.exec(key)
    if (!match) {
      out[key] = value
      continue
    }
    const [, parent, child] = match
    if (!out[parent] || typeof out[parent] !== 'object') out[parent] = {}
    out[parent][child] = value
  }
  return out
}

const asString = (value) => (typeof value === 'string' ? value : value == null ? '' : String(value))

function secretsMatch(given, expected) {
  if (typeof given !== 'string') return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

async function formalSale(saleId) {
  const token = process.env.GUMROAD_ACCESS_TOKEN
  if (!token || !saleId) return { error: 'missing_token' }
  try {
    const response = await fetch(
      `https://api.gumroad.com/v2/sales/${encodeURIComponent(saleId)}?access_token=${encodeURIComponent(token)}`,
      { headers: { Accept: 'application/json' } },
    )
    if (!response.ok) return { error: `gumroad ${response.status}` }
    const data = await response.json()
    return data && data.success && data.sale ? { sale: data.sale } : { error: 'sale not found' }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'gumroad request failed' }
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ ok: false, error: 'method_not_allowed' })
  }

  const secret = process.env.GUMROAD_PING_SECRET
  if (!secret) {
    return res.status(500).json({ ok: false, error: 'missing_ping_secret' })
  }

  const url = new URL(req.url ?? '/', 'https://leenkr.app')
  if (!secretsMatch(url.searchParams.get('secret') ?? '', secret)) {
    return res.status(401).json({ ok: false, error: 'bad_secret' })
  }

  // Fail closed: without the Gumroad API readback, a ping is only a claim.
  if (!process.env.GUMROAD_ACCESS_TOKEN) {
    return res.status(503).json({ ok: false, error: 'verifier_not_configured' })
  }

  const supabaseUrl = process.env.SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceKey) {
    return res.status(500).json({ ok: false, error: 'missing_supabase_env' })
  }

  let payload
  try {
    payload = nest(await readFormBody(req))
  } catch (error) {
    return res.status(400).json({ ok: false, error: error instanceof Error ? error.message : 'bad_body' })
  }

  const saleId = asString(payload.sale_id)
  if (!saleId) {
    return res.status(400).json({ ok: false, error: 'missing_sale_id' })
  }

  // The API copy of the sale is the trustworthy one. Everything that decides
  // the account and the plan comes from it, never from the POST body alone.
  const verified = await formalSale(saleId)
  if (verified.error) {
    return res.status(502).json({ ok: false, error: verified.error })
  }
  const sale = verified.sale
  if (!sale) {
    return res.status(502).json({ ok: false, error: 'sale not verified' })
  }

  const kind = asString(payload.resource_name) || 'sale'
  const grantKind = kind === 'sale' || kind === 'subscription_restarted'
  // A refunded sale must never start or extend a plan.
  if (grantKind && sale.refunded === true) {
    return res.status(200).json({ ok: true, ignored: 'refunded' })
  }

  payload = {
    resource_name: kind,
    sale_id: saleId,
    product_id: asString(sale.product_id),
    email: asString(sale.email),
    subscription_id: asString(sale.subscription_id),
    recurrence: asString(sale.recurrence),
    price: sale.price,
    refunded: sale.refunded ?? false,
    // Prefer the url_params on Gumroad's own sale record when it carries them.
    url_params:
      sale.url_params && typeof sale.url_params === 'object' ? sale.url_params : payload.url_params ?? {},
  }

  let response
  try {
    response = await fetch(`${supabaseUrl}/rest/v1/rpc/apply_gumroad_sale`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Prefer: 'return=representation',
      },
      body: JSON.stringify({ payload }),
    })
  } catch (error) {
    return res.status(502).json({ ok: false, error: error instanceof Error ? error.message : 'supabase request failed' })
  }

  if (!response.ok) {
    const text = await response.text().catch(() => '')
    return res.status(502).json({ ok: false, error: `supabase ${response.status}`, detail: text.slice(0, 300) })
  }

  const result = await response.json().catch(() => null)
  // A ping that found no account is still delivered: retrying cannot help.
  return res.status(200).json({ ok: true, result })
}
