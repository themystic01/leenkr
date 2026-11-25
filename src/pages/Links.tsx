import { LinksEditor } from '../components/ContentEditors'
import UpgradePrompt from '../components/UpgradePrompt'
import { useSession } from '../auth'
import { PLAN_LIMITS } from '../lib/plans'
import { uid, useProfile } from '../store'

export default function Links() {
  const { profile, save } = useProfile()
  const { session } = useSession()

  const plan = session?.plan ?? 'free'
  const limit = PLAN_LIMITS[plan].links
  const atCap = limit !== null && profile.links.length >= limit

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Your page · section two</p>
          <h1 className="page-title">Links</h1>
          <p className="page-sub">
            Writing, videos, press — anything worth a click. Visitors only see this when the Links tab is
            open.
          </p>
        </div>
      </header>

      {atCap ? (
        <UpgradePrompt
          title={`Free plan limit reached — ${limit} links`}
          note="Pro ($4/month) and Creator ($9/month) both include unlimited links. The links you have now stay live."
        />
      ) : null}

      <div className="card">
        <div className="card-head">
          <h2 className="card-title">Listed links</h2>
          <span className="card-note">
            {limit === null ? profile.links.length : `${profile.links.length} of ${limit}`}{' '}
            {profile.links.length === 1 ? 'link' : 'links'}
          </span>
        </div>
        <LinksEditor
          items={profile.links}
          addDisabled={atCap}
          onAdd={(item) => save({ ...profile, links: [...profile.links, { ...item, id: uid('l') }] })}
          onRemove={(id) => save({ ...profile, links: profile.links.filter((l) => l.id !== id) })}
        />
      </div>
    </div>
  )
}
