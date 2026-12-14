import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowUpRight,
  Eye,
  Monitor,
  MousePointerClick,
  Smartphone,
  Tablet,
  TrendingUp,
} from 'lucide-react'
import { fetchPageInsight, type PageInsight } from '../lib/api'
import { hostOf, useProfile, type Insight, type InsightRange } from '../store'
import { usePageTitle } from '../lib/title'

const RANGES: { value: InsightRange; label: string }[] = [
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
]

const DEVICE_ICONS = { mobile: Smartphone, desktop: Monitor, tablet: Tablet } as const
const DEVICE_LABELS = { mobile: 'Mobile', desktop: 'Desktop', tablet: 'Tablet' } as const
const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// A referrer is stored as its hostname, so the common ones get a nicer name.
const SOURCE_LABELS: Record<string, string> = {
  direct: 'Direct or typed',
  instagram: 'Instagram',
  'l.instagram.com': 'Instagram',
  'x.com': 'X',
  'twitter.com': 'X',
  't.co': 'X',
  linkedin: 'LinkedIn',
  'lnkd.in': 'LinkedIn',
  'facebook.com': 'Facebook',
  'l.facebook.com': 'Facebook',
  'google.com': 'Google',
  'news.ycombinator.com': 'Hacker News',
}

const pct = (value: number) => `${Math.round(value * 100)}%`

function dayLabel(key: string, range: InsightRange) {
  const date = new Date(`${key}T00:00:00`)
  if (range <= 7) return DAY_LABELS[date.getDay()]
  return `${date.getDate()}/${date.getMonth() + 1}`
}

// Turns the recorded counts into the shape this screen draws.
function toInsight(raw: PageInsight, range: InsightRange, links: { id: string; title: string; url: string }[]): Insight {
  const daily = raw.daily.map((day) => ({ ...day, label: dayLabel(day.key, range) }))
  const busiest = daily.reduce<Insight['busiest']>(
    (best, day) => (day.value > 0 && (best === null || day.value > best.value) ? day : best),
    null,
  )

  const sources = raw.sources
    .map((source) => ({
      key: source.key,
      label: SOURCE_LABELS[source.key] ?? source.key,
      clicks: source.clicks,
      share: raw.clicks > 0 ? source.clicks / raw.clicks : 0,
    }))
    .sort((a, b) => b.clicks - a.clicks)

  const devices = raw.devices.map((device) => ({
    key: device.key,
    label: DEVICE_LABELS[device.key],
    visits: device.visits,
    share: raw.views > 0 ? device.visits / raw.views : 0,
  }))

  const linkRows = links
    .map((link) => {
      const clicks = raw.linkClicks[link.id] ?? 0
      return {
        id: link.id,
        title: link.title,
        host: hostOf(link.url),
        clicks,
        share: raw.clicks > 0 ? clicks / raw.clicks : 0,
      }
    })
    .sort((a, b) => b.clicks - a.clicks)

  return {
    range,
    views: raw.views,
    clicks: raw.clicks,
    clickRate: raw.views > 0 ? raw.clicks / raw.views : 0,
    daily,
    busiest,
    sources,
    devices,
    links: linkRows,
  }
}

export default function Insight() {
  usePageTitle('Insight · Leenkr')
  const { profile, pageId } = useProfile()
  const [range, setRange] = useState<InsightRange>(7)
  const [raw, setRaw] = useState<PageInsight | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!pageId) {
      setRaw(null)
      setLoading(false)
      return
    }
    let alive = true
    setLoading(true)
    fetchPageInsight(pageId, range).then((result) => {
      if (!alive) return
      setRaw(result)
      setLoading(false)
    })
    return () => {
      alive = false
    }
  }, [pageId, range])

  if (loading) {
    return (
      <div className="page">
        <header className="page-head">
          <div>
            <p className="eyebrow">Creator Studio</p>
            <h1 className="page-title">Insight</h1>
            <p className="page-sub">Where people find your page, what they click, and the screens they click from.</p>
          </div>
        </header>
        <div className="card empty-card">
          <span className="empty-mark">L</span>
          <p>Counting the last {range} days…</p>
        </div>
      </div>
    )
  }

  if (!raw || raw.views === 0) {
    return (
      <div className="page">
        <header className="page-head">
          <div>
            <p className="eyebrow">Creator Studio</p>
            <h1 className="page-title">Insight</h1>
            <p className="page-sub">Where people find your page, what they click, and the screens they click from.</p>
          </div>
        </header>
        <div className="card empty-card">
          <span className="empty-mark">L</span>
          <p>
            Nothing to count yet. Publish your page and share the link once — the numbers start here as soon
            as somebody arrives.
          </p>
          <Link className="btn ghost" to="/dashboard/profile">
            Work on your page
          </Link>
        </div>
      </div>
    )
  }

  const numbers = toInsight(raw, range, profile.links)
  const peak = numbers.daily.reduce((most, day) => Math.max(most, day.value), 0) || 1
  const totalClicks = numbers.clicks.toLocaleString()

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Creator Studio</p>
          <h1 className="page-title">Insight</h1>
          <p className="page-sub">Where people find your page, what they click, and the screens they click from.</p>
        </div>
        <div className="head-actions">
          <div className="range-switch" role="group" aria-label="Date range">
            {RANGES.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={range === option.value}
                onClick={() => setRange(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <section className="stat-grid" aria-label="Totals">
        <div className="stat">
          <p className="stat-label">
            <Eye size={13} /> Page views
          </p>
          <p className="stat-value">{numbers.views.toLocaleString()}</p>
          <p className="stat-hint">Last {range} days</p>
        </div>
        <div className="stat">
          <p className="stat-label">
            <MousePointerClick size={13} /> Link clicks
          </p>
          <p className="stat-value">{numbers.clicks.toLocaleString()}</p>
          <p className="stat-hint">Across {numbers.links.length} links</p>
        </div>
        <div className="stat">
          <p className="stat-label">
            <TrendingUp size={13} /> Click rate
          </p>
          <p className="stat-value">{pct(numbers.clickRate)}</p>
          <p className="stat-hint">Visitors who clicked</p>
        </div>
        <div className="stat">
          <p className="stat-label">Busiest day</p>
          <p className="stat-value stat-value--word">{numbers.busiest?.label ?? '—'}</p>
          <p className="stat-hint">{numbers.busiest ? `${numbers.busiest.value} clicks` : 'No clicks yet'}</p>
        </div>
      </section>

      <section className="card insight-card">
        <div className="card-head">
          <h2 className="card-title">Clicks per day</h2>
          <span className="card-note">Peak {peak}</span>
        </div>
        <div
          className="insight-chart"
          role="img"
          aria-label={`Link clicks over the last ${range} days, ${totalClicks} in total, peaking at ${peak} on ${numbers.busiest?.label ?? 'no day'}`}
        >
          {numbers.daily.map((day, index) => (
            <div className="insight-day" key={day.key}>
              <span className="insight-col">
                <span
                  className="insight-bar"
                  style={{ height: `${Math.max(2, Math.round((day.value / peak) * 100))}%` }}
                  title={`${day.label}: ${day.value} clicks`}
                />
              </span>
              <span className="insight-day-label">
                {range === 7 || index % 5 === 0 || index === numbers.daily.length - 1 ? day.label : ''}
              </span>
            </div>
          ))}
        </div>
      </section>

      <div className="insight-pair">
        <section className="card">
          <div className="card-head">
            <h2 className="card-title">Where clicks come from</h2>
            <span className="card-note">{totalClicks} clicks</span>
          </div>
          {numbers.sources.length === 0 ? (
            <p className="block-note">No clicks yet in this range.</p>
          ) : (
            <ul className="insight-list">
              {numbers.sources.map((source) => (
                <li className="insight-row" key={source.key}>
                  <span className="insight-row-label">{source.label}</span>
                  <span className="insight-track">
                    <span className="insight-fill" style={{ width: pct(source.share) }} />
                  </span>
                  <span className="insight-row-value">
                    {pct(source.share)}
                    <span className="insight-row-count">{source.clicks}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2 className="card-title">Devices used</h2>
            <span className="card-note">{numbers.views.toLocaleString()} visits</span>
          </div>
          <ul className="insight-list">
            {numbers.devices.map((device) => {
              const Icon = DEVICE_ICONS[device.key]
              return (
                <li className="insight-row" key={device.key}>
                  <span className="insight-row-label insight-device">
                    <Icon size={15} />
                    {device.label}
                  </span>
                  <span className="insight-track">
                    <span className="insight-fill insight-fill--ink" style={{ width: pct(device.share) }} />
                  </span>
                  <span className="insight-row-value">
                    {pct(device.share)}
                    <span className="insight-row-count">{device.visits.toLocaleString()}</span>
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      </div>

      <section className="card insight-card">
        <div className="card-head">
          <h2 className="card-title">Most clicked links</h2>
          <Link className="card-note insight-edit" to="/dashboard/links">
            Edit links
            <ArrowUpRight size={13} />
          </Link>
        </div>
        {numbers.links.length === 0 ? (
          <p className="block-note">No links on the page yet — add one and it shows up here.</p>
        ) : (
          <ul className="insight-links">
            {numbers.links.map((link, index) => (
              <li className="insight-link-row" key={link.id}>
                <span className="insight-link-rank">{index + 1}</span>
                <span className="insight-link-body">
                  <span className="insight-link-title">{link.title}</span>
                  <span className="insight-link-host">{link.host}</span>
                </span>
                <span className="insight-link-bar">
                  <span style={{ width: pct(link.share) }} />
                </span>
                <span className="insight-link-value">{link.clicks.toLocaleString()}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="insight-note">
        These numbers are counted from real visits and clicks on your page. Only you can see them.
      </p>
    </div>
  )
}
