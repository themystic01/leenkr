import type {
  ConnectItem,
  ConnectKind,
  Currency,
  LinkItem,
  PlatformKey,
  Product,
  Profile,
} from '../store'
import { backend } from './supabase'

/** A page as the database holds it, shaped like the studio's Profile. */
export type PublicPage = { id: string; profile: Profile }

type PageRow = {
  id: string
  username: string
  name: string
  bio: string
  photo_url: string | null
  published: boolean
  verified: boolean
  domain: string
  domain_status: 'none' | 'pending' | 'connected'
  theme: Profile['appearance']['theme']
  accent: Profile['appearance']['accent']
  motion: Profile['appearance']['motion']
  two_factor: boolean
}

type SocialRow = { id: string; platform: PlatformKey; handle: string }
type ProductRow = {
  id: string
  title: string
  category: string
  price: number | string
  currency: Currency
  is_free: boolean
  cta_text: string
  description: string
  image_url: string | null
  external_url: string | null
  // Older rows were written before external_url existed and only have this one.
  url: string | null
}
type LinkRow = { id: string; title: string; url: string }
type ConnectRow = { id: string; kind: ConnectKind; label: string; value: string }

export type EventTarget = 'link' | 'product' | 'connect' | 'social'

const PRODUCT_COLUMNS =
  'id, title, category, price, currency, is_free, cta_text, description, image_url, external_url, url'

function toProduct(row: ProductRow): Product {
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    price: Number(row.price),
    currency: row.currency,
    isFree: row.is_free,
    ctaText: row.cta_text,
    description: row.description,
    image: row.image_url,
    externalUrl: row.external_url || row.url || null,
  }
}

function toProfile(
  page: PageRow,
  socials: SocialRow[],
  products: ProductRow[],
  links: LinkRow[],
  connects: ConnectRow[],
): Profile {
  return {
    name: page.name,
    username: page.username,
    email: '',
    bio: page.bio,
    photo: page.photo_url,
    socials: socials.map((row) => ({ id: row.id, platform: row.platform, handle: row.handle })),
    products: products.map(toProduct),
    links: links.map<LinkItem>((row) => ({ id: row.id, title: row.title, url: row.url })),
    connects: connects.map<ConnectItem>((row) => ({
      id: row.id,
      kind: row.kind,
      label: row.label,
      value: row.value,
    })),
    tools: [],
    verified: page.verified,
    published: page.published,
    security: { twoFactor: page.two_factor },
    domain: page.domain,
    domainStatus: page.domain_status,
    appearance: { theme: page.theme, accent: page.accent, motion: page.motion },
  }
}

async function hydrate(page: PageRow): Promise<PublicPage> {
  const db = backend!
  const [socials, products, links, connects] = await Promise.all([
    db.from('page_socials').select('id, platform, handle').eq('page_id', page.id).order('position'),
    db.from('page_products').select(PRODUCT_COLUMNS).eq('page_id', page.id).order('position'),
    db.from('page_links').select('id, title, url').eq('page_id', page.id).order('position'),
    db.from('page_connects').select('id, kind, label, value').eq('page_id', page.id).order('position'),
  ])

  return {
    id: page.id,
    profile: toProfile(
      page,
      (socials.data ?? []) as SocialRow[],
      (products.data ?? []) as ProductRow[],
      (links.data ?? []) as LinkRow[],
      (connects.data ?? []) as ConnectRow[],
    ),
  }
}

/** Reads one published page and its content. Returns null when the handle is unknown. */
export async function fetchPublicPage(username: string): Promise<PublicPage | null> {
  const db = backend
  if (!db) return null

  const { data, error } = await db
    .from('pages')
    .select('*')
    .eq('username', username.trim().toLowerCase())
    .maybeSingle()

  if (error || !data) return null
  return hydrate(data as PageRow)
}

/** Reads the signed-in creator's own page, draft included. */
export async function fetchMyPage(userId: string): Promise<PublicPage | null> {
  const db = backend
  if (!db) return null

  const { data, error } = await db.from('pages').select('*').eq('owner_id', userId).maybeSingle()
  if (error || !data) return null
  return hydrate(data as PageRow)
}

export async function isHandleAvailable(handle: string): Promise<boolean> {
  const db = backend
  if (!db) return true
  const { data, error } = await db.rpc('handle_taken', { candidate: handle })
  if (error) return false
  return data !== true
}

function pageFields(profile: Profile) {
  return {
    username: profile.username.trim().toLowerCase(),
    name: profile.name,
    bio: profile.bio,
    photo_url: profile.photo,
    published: profile.published,
    verified: profile.verified,
    domain: profile.domain,
    domain_status: profile.domainStatus,
    theme: profile.appearance.theme,
    accent: profile.appearance.accent,
    motion: profile.appearance.motion,
    two_factor: profile.security.twoFactor,
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function productFields(pageId: string, product: Product, position: number) {
  return {
    id: product.id,
    page_id: pageId,
    title: product.title,
    category: product.category,
    price: product.isFree ? 0 : product.price,
    currency: product.currency,
    is_free: product.isFree,
    cta_text: product.ctaText,
    description: product.description,
    image_url: product.image,
    external_url: product.externalUrl,
    position,
  }
}

// The studio edits whole lists at once. Products are upserted by id instead of
// recreated, because click events point at those ids.
async function writeContent(pageId: string, profile: Profile): Promise<string | null> {
  const db = backend!

  const replaceSimple = async <T>(
    table: 'page_socials' | 'page_links' | 'page_connects',
    rows: T[],
  ): Promise<string | null> => {
    const { error } = await db.from(table).delete().eq('page_id', pageId)
    if (error) return error.message
    if (rows.length === 0) return null
    const { error: insertError } = await db.from(table).insert(rows as never)
    return insertError?.message ?? null
  }

  const socialError = await replaceSimple(
    'page_socials',
    profile.socials.map((social, index) => ({
      page_id: pageId,
      platform: social.platform,
      handle: social.handle,
      position: index,
    })),
  )
  if (socialError) return socialError

  const linkError = await replaceSimple(
    'page_links',
    profile.links.map((link, index) => ({
      page_id: pageId,
      title: link.title,
      url: link.url,
      position: index,
    })),
  )
  if (linkError) return linkError

  const connectError = await replaceSimple(
    'page_connects',
    profile.connects.map((connect, index) => ({
      page_id: pageId,
      kind: connect.kind,
      label: connect.label,
      value: connect.value,
      position: index,
    })),
  )
  if (connectError) return connectError

  // Products: remove the ones that are gone, upsert the rest.
  const kept = profile.products.filter((product) => UUID.test(product.id)).map((product) => product.id)
  let removal = db.from('page_products').delete().eq('page_id', pageId)
  if (kept.length > 0) removal = removal.not('id', 'in', `(${kept.join(',')})`)
  const { error: removeError } = await removal
  if (removeError) return removeError.message

  if (profile.products.length > 0) {
    const rows = profile.products.map((product, index) => productFields(pageId, product, index))
    const { error } = await db.from('page_products').upsert(rows, { onConflict: 'id' })
    if (error) return error.message
  }

  return null
}

/** A handle two people want is the one write error worth naming out loud. */
function writeError(error: { message: string; code?: string }): string {
  if (error.code === '23505' && /username/i.test(error.message)) {
    return 'That handle is already taken. Try another.'
  }
  return error.message
}

/** Creates a page for a new creator. Returns its id, or the reason it failed. */
export async function createPage(
  profile: Profile,
  userId: string,
): Promise<{ id?: string; error?: string }> {
  const db = backend
  if (!db) return { error: 'No backend configured.' }

  const { data, error } = await db
    .from('pages')
    .insert({ ...pageFields(profile), owner_id: userId })
    .select('id')
    .single()

  if (error || !data) return { error: error ? writeError(error) : 'Could not create the page.' }

  const id = (data as { id: string }).id
  const contentError = await writeContent(id, profile)
  return contentError ? { id, error: contentError } : { id }
}

/** Writes the whole page back. Returns an error message, or null on success. */
export async function savePage(pageId: string, profile: Profile): Promise<string | null> {
  const db = backend
  if (!db) return null

  const { error } = await db.from('pages').update(pageFields(profile)).eq('id', pageId)
  if (error) return writeError(error)
  return writeContent(pageId, profile)
}

function device(): 'mobile' | 'desktop' | 'tablet' {
  const width = typeof window === 'undefined' ? 1200 : window.innerWidth
  if (width < 640) return 'mobile'
  if (width < 1024) return 'tablet'
  return 'desktop'
}

function source(): string {
  if (typeof document === 'undefined' || !document.referrer) return 'direct'
  try {
    return new URL(document.referrer).hostname.replace(/^www\./, '') || 'direct'
  } catch {
    return 'direct'
  }
}

/** One page's recorded events, counted up for the Insight screen. */
export type PageInsight = {
  views: number
  clicks: number
  /** Clicks per local day, oldest first. */
  daily: { key: string; value: number }[]
  sources: { key: string; clicks: number }[]
  devices: { key: 'mobile' | 'desktop' | 'tablet'; visits: number }[]
  /** Link id to click count. */
  linkClicks: Record<string, number>
}

const EVENT_PAGE = 1000
// A busy page could hold more rows than one reply carries. Read a bounded
// number of pages instead of letting the read run away.
const EVENT_MAX = 20000

function localDay(date: Date): string {
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

/**
 * Counts the real views and clicks for one page over the last `days` days,
 * today included. Returns null when the read fails or there is no backend.
 */
export async function fetchPageInsight(pageId: string, days: number): Promise<PageInsight | null> {
  const db = backend
  if (!db) return null

  const start = new Date()
  start.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() - (days - 1))
  const since = start.toISOString()

  const daily = new Map<string, number>()
  for (let index = 0; index < days; index += 1) {
    const date = new Date(start)
    date.setDate(start.getDate() + index)
    daily.set(localDay(date), 0)
  }

  let offset = 0
  let views = 0
  let clicks = 0
  const sources = new Map<string, number>()
  const devices = { mobile: 0, desktop: 0, tablet: 0 }
  const linkClicks: Record<string, number> = {}

  while (offset < EVENT_MAX) {
    const { data, error } = await db
      .from('page_events')
      .select('kind, target_kind, target_id, source, device, created_at')
      .eq('page_id', pageId)
      .gte('created_at', since)
      .order('created_at', { ascending: true })
      .range(offset, offset + EVENT_PAGE - 1)

    if (error) return null

    const rows = (data ?? []) as {
      kind: string
      target_kind: EventTarget | null
      target_id: string | null
      source: string | null
      device: string | null
      created_at: string
    }[]

    for (const row of rows) {
      if (row.kind === 'view') {
        views += 1
        const device = row.device === 'mobile' || row.device === 'tablet' ? row.device : 'desktop'
        devices[device] += 1
        continue
      }

      if (row.kind !== 'click') continue
      clicks += 1
      const day = localDay(new Date(row.created_at))
      if (daily.has(day)) daily.set(day, (daily.get(day) ?? 0) + 1)
      const key = row.source && row.source !== 'direct' ? row.source : 'direct'
      sources.set(key, (sources.get(key) ?? 0) + 1)
      if (row.target_kind === 'link' && row.target_id) {
        linkClicks[row.target_id] = (linkClicks[row.target_id] ?? 0) + 1
      }
    }

    if (rows.length < EVENT_PAGE) break
    offset += EVENT_PAGE
  }

  return {
    views,
    clicks,
    daily: [...daily].map(([key, value]) => ({ key, value })),
    sources: [...sources].map(([key, count]) => ({ key, clicks: count })),
    devices: [
      { key: 'mobile', visits: devices.mobile },
      { key: 'desktop', visits: devices.desktop },
      { key: 'tablet', visits: devices.tablet },
    ],
    linkClicks,
  }
}

/**
 * Writes one view or click for a page. Fire and forget: a visitor should never
 * notice analytics failing, and anonymous visitors are allowed to insert here.
 */
export function recordPageEvent(
  pageId: string,
  kind: 'view' | 'click',
  target?: { kind: EventTarget; id: string },
): void {
  if (!backend) return
  void backend
    .from('page_events')
    .insert({
      page_id: pageId,
      kind,
      target_kind: target?.kind ?? null,
      target_id: target?.id ?? null,
      source: source(),
      device: device(),
    })
    .then(({ error }) => {
      if (error && import.meta.env.DEV) console.warn('[leenkr] event dropped:', error.message)
    })
}
