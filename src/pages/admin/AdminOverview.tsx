import { useEffect, useState } from 'react'
import { ArrowUpRight, ShieldCheck } from 'lucide-react'
import { usePageTitle } from '../../lib/title'
import {
  adminStats,
  listAdminPages,
  when,
  type AdminPageRow,
  type AdminStats,
} from '../../lib/admin'

function statePill(row: AdminPageRow) {
  if (row.suspendedAt) return { label: 'Suspended', className: 'pill' }
  if (row.published) return { label: 'Live', className: 'pill live' }
  return { label: 'Draft', className: 'pill' }
}

export default function AdminOverview() {
  usePageTitle('Admin · Leenkr')
  const [stats, setStats] = useState<AdminStats | null>(null)
  const [recent, setRecent] = useState<AdminPageRow[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    Promise.all([adminStats(), listAdminPages({ limit: 6 })])
      .then(([nextStats, pages]) => {
        if (!alive) return
        setStats(nextStats)
        setRecent(pages.rows)
      })
      .catch((problem: Error) => alive && setError(problem.message))
    return () => {
      alive = false
    }
  }, [])

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Operators</p>
          <h1 className="page-title">Overview</h1>
          <p className="page-sub">Creators, pages and catalogues across Leenkr.</p>
        </div>
        <span className="pill live">
          <ShieldCheck size={13} /> Admin
        </span>
      </header>

      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="stat-grid">
        <div className="stat">
          <span className="stat-label">Creators</span>
          <p className="stat-value">{stats?.creators ?? '—'}</p>
          <p className="stat-hint">{stats ? `${stats.pages} pages` : 'Loading'}</p>
        </div>
        <div className="stat">
          <span className="stat-label">Live pages</span>
          <p className="stat-value">{stats?.live ?? '—'}</p>
          <p className="stat-hint">
            {stats ? `${stats.draft} draft · ${stats.suspended} suspended` : 'Loading'}
          </p>
        </div>
        <div className="stat">
          <span className="stat-label">Products</span>
          <p className="stat-value">{stats?.products ?? '—'}</p>
          <p className="stat-hint">Cards listed across every page</p>
        </div>
        <div className="stat">
          <span className="stat-label">Verified</span>
          <p className="stat-value">{stats?.verified ?? '—'}</p>
          <p className="stat-hint">Pages carrying the badge</p>
        </div>
      </div>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">Recent pages</h2>
          <a className="btn ghost sm" href="/admin/creators">
            All creators <ArrowUpRight size={15} />
          </a>
        </div>

        {recent.length === 0 && !error ? (
          <p className="empty-panel">No pages yet.</p>
        ) : (
          <ul className="admin-list">
            {recent.map((row) => {
              const pill = statePill(row)
              return (
                <li className="admin-row" key={row.id}>
                  <div className="admin-who">
                    <p className="admin-name">{row.name || row.username}</p>
                    <p className="admin-meta">@{row.username}</p>
                  </div>
                  <span className={pill.className}>{pill.label}</span>
                  <dl className="admin-figures">
                    <div>
                      <dt>Products</dt>
                      <dd>{row.products}</dd>
                    </div>
                    <div>
                      <dt>Joined</dt>
                      <dd>{when(row.createdAt)}</dd>
                    </div>
                  </dl>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
