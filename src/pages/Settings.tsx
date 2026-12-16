import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Check,
  Copy,
  CreditCard,
  Globe,
  KeyRound,
  Lock,
  Palette,
  ShieldCheck,
  Trash2,
  User,
  type LucideIcon,
} from 'lucide-react'
import PasswordInput from '../components/PasswordInput'
import { useSession } from '../auth'
import { isHandleAvailable } from '../lib/api'
import {
  GUMROAD_LIBRARY_URL,
  checkoutUrl,
  loadOffers,
  offerCode,
  type PaidPlan,
  type PlanOffer,
} from '../lib/billing'
import { passwordProblem } from '../lib/password'
import { PLAN_LABELS, PLAN_LIMITS } from '../lib/plans'
import { backend } from '../lib/supabase'
import {
  PAGE_ACCENTS,
  PAGE_MOTIONS,
  PAGE_THEMES,
  useProfile,
  type DomainStatus,
  type PageAccent,
  type PageMotion,
  type PageTheme,
} from '../store'

type SectionKey = 'account' | 'plan' | 'security' | 'domain' | 'appearance'

const SECTIONS: { key: SectionKey; label: string; icon: LucideIcon }[] = [
  { key: 'account', label: 'Account', icon: User },
  { key: 'plan', label: 'Plan', icon: CreditCard },
  { key: 'security', label: 'Security', icon: ShieldCheck },
  { key: 'domain', label: 'Domain', icon: Globe },
  { key: 'appearance', label: 'Appearance', icon: Palette },
]

// Must match the shape the pages table accepts, or the save is rejected outright.
const USERNAME_PATTERN = /^[a-z0-9-_]{3,24}$/
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const DOMAIN_PATTERN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i

function Saved({ children }: { children: string }) {
  return (
    <p className="saved-note">
      <Check size={14} />
      {children}
    </p>
  )
}

function AccountPanel() {
  const { profile, save } = useProfile()
  const { session, signOut } = useSession()
  const navigate = useNavigate()
  const [email, setEmail] = useState(profile.email)
  const [username, setUsername] = useState(profile.username)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    setEmail(profile.email)
    setUsername(profile.username)
  }, [profile.email, profile.username])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const nextEmail = email.trim()
    const nextUsername = username.trim().toLowerCase().replace(/^@/, '')
    const found: Record<string, string> = {}
    if (!EMAIL_PATTERN.test(nextEmail)) found.email = 'Enter a valid email address.'
    if (!USERNAME_PATTERN.test(nextUsername)) {
      found.username = 'Use 3–24 lowercase letters, numbers, dashes or underscores.'
    }
    setErrors(found)
    setSaved(false)
    if (Object.keys(found).length > 0) return

    // Someone else may already own this handle.
    if (nextUsername !== profile.username && !(await isHandleAvailable(nextUsername))) {
      setErrors({ username: 'That handle isn’t available. Try another.' })
      return
    }

    save({ ...profile, email: nextEmail, username: nextUsername })
    setUsername(nextUsername)
    setSaved(true)
  }

  const dirty = email.trim() !== profile.email || username.trim().toLowerCase() !== profile.username

  return (
    <form className="card settings-card" onSubmit={submit} noValidate>
      <div className="card-head">
        <h2 className="card-title">Account</h2>
        <span className="card-note">How you sign in</span>
      </div>
      <p className="tool-copy">
        Your email is what you sign in with. Your username is the address of your page.
      </p>

      <div className="field">
        <label htmlFor="account-email">Email</label>
        <input
          id="account-email"
          className="input"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        {errors.email ? <p className="field-error">{errors.email}</p> : null}
      </div>

      <div className="field">
        <label htmlFor="account-username">Username</label>
        <div className="input-prefix">
          <span className="prefix">leenkr.app/</span>
          <input
            id="account-username"
            value={username}
            autoComplete="username"
            spellCheck={false}
            onChange={(event) => setUsername(event.target.value)}
          />
        </div>
        {errors.username ? (
          <p className="field-error">{errors.username}</p>
        ) : (
          <p className="hint">Changing this changes your public link. Old links will stop working.</p>
        )}
      </div>

      <div className="editor-foot">
        <div className="foot-right">
          {saved ? <Saved>Account updated.</Saved> : null}
        </div>
        <button type="submit" className="btn" disabled={!dirty}>
          Save account
        </button>
      </div>

      <div className="session-row">
        <div>
          <p className="session-title">Signed in as {session?.email}</p>
        </div>
        <button
          type="button"
          className="btn ghost sm"
          onClick={() => {
            signOut()
            navigate('/login')
          }}
        >
          Sign out
        </button>
      </div>
    </form>
  )
}

type MfaFactorInfo = { id: string; name: string; verified: boolean }

function TwoFactorSection({
  factors,
  mfaEnabled,
  reload,
}: {
  factors: MfaFactorInfo[]
  mfaEnabled: boolean
  reload: () => Promise<void>
}) {
  const [enrolling, setEnrolling] = useState<{ id: string; qr: string; secret: string } | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmOff, setConfirmOff] = useState('')
  const [copied, setCopied] = useState(false)

  const start = async () => {
    if (!backend) return
    setError('')
    setNotice('')
    setBusy(true)
    // Drop half-finished setups from earlier visits so the factor limit is not hit.
    const { data: listed } = await backend.auth.mfa.listFactors()
    for (const stale of (listed?.totp ?? []).filter((item) => item.status !== 'verified')) {
      await backend.auth.mfa.unenroll({ factorId: stale.id })
    }
    const { data, error: enrollError } = await backend.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'Leenkr',
    })
    setBusy(false)
    if (enrollError || !data) {
      setError(enrollError?.message ?? 'Could not start setup. Try again.')
      return
    }
    setEnrolling({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret })
    setCode('')
  }

  const verify = async (event: FormEvent) => {
    event.preventDefault()
    if (!backend || !enrolling) return
    const trimmed = code.trim()
    if (!/^\d{6}$/.test(trimmed)) {
      setError('Enter the 6-digit code from your authenticator app.')
      return
    }
    setBusy(true)
    setError('')
    const { error: verifyError } = await backend.auth.mfa.challengeAndVerify({
      factorId: enrolling.id,
      code: trimmed,
    })
    setBusy(false)
    if (verifyError) {
      setError(verifyError.message || 'That code did not work. Try the next code.')
      return
    }
    setEnrolling(null)
    setCode('')
    setNotice('Two-factor authentication is on. You will be asked for a code at sign-in.')
    await reload()
  }

  const cancelSetup = async () => {
    if (backend && enrolling) {
      await backend.auth.mfa.unenroll({ factorId: enrolling.id })
    }
    setEnrolling(null)
    setCode('')
    setError('')
  }

  const turnOff = async (factorId: string) => {
    if (!backend) return
    setBusy(true)
    setError('')
    setNotice('')
    const { error: offError } = await backend.auth.mfa.unenroll({ factorId })
    setBusy(false)
    if (offError) {
      setError(offError.message)
      return
    }
    setConfirmOff('')
    setNotice('Two-factor authentication is off.')
    await reload()
  }

  const copySecret = async () => {
    if (!enrolling) return
    try {
      await navigator.clipboard.writeText(enrolling.secret)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setError('Copying is blocked in this browser — select the key and copy it by hand.')
    }
  }

  const verifiedFactors = factors.filter((factor) => factor.verified)
  const qrSrc = enrolling
    ? enrolling.qr.startsWith('data:')
      ? enrolling.qr
      : `data:image/svg+xml;utf-8,${encodeURIComponent(enrolling.qr)}`
    : ''

  return (
    <section className="card settings-card">
      <div className="settings-row">
        <span className="settings-mark">
          <Lock size={17} />
        </span>
        <div className="settings-copy">
          <h2 className="card-title">Two-factor authentication</h2>
          <p className="tool-copy">
            {!backend
              ? 'An authenticator app needs a connected account.'
              : mfaEnabled
                ? 'On. Signing in asks for a 6-digit code from your authenticator app.'
                : 'Off. Add an authenticator app so signing in asks for a 6-digit code as well as your password.'}
          </p>
        </div>
        {backend ? <span className={mfaEnabled ? 'pill live' : 'pill'}>{mfaEnabled ? 'On' : 'Off'}</span> : null}
      </div>

      {backend && enrolling ? (
        <form onSubmit={verify} noValidate>
          <ol className="settings-hint" style={{ margin: '0 0 14px', paddingLeft: 18 }}>
            <li>Scan this QR code with your authenticator app.</li>
            <li>Or type the setup key into the app.</li>
            <li>Then enter the 6-digit code the app shows.</li>
          </ol>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'flex-start' }}>
            <img
              src={qrSrc}
              alt="QR code for the authenticator app"
              width={180}
              height={180}
              style={{ background: '#fff', padding: 8, borderRadius: 12, border: '1px solid var(--line, #e7e5e4)' }}
            />
            <div style={{ flex: 1, minWidth: 220 }}>
              <div className="field">
                <label htmlFor="mfa-secret">Setup key</label>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    id="mfa-secret"
                    className="input mono"
                    readOnly
                    value={enrolling.secret}
                    onFocus={(event) => event.currentTarget.select()}
                  />
                  <button type="button" className="btn ghost sm" onClick={() => void copySecret()}>
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
              <div className="field">
                <label htmlFor="mfa-code">6-digit code</label>
                <input
                  id="mfa-code"
                  className="input mono"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="123456"
                  value={code}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                />
              </div>
            </div>
          </div>
          <div className="editor-foot">
            <div className="foot-right">
              {error ? <span className="form-note">{error}</span> : null}
            </div>
            <div className="head-actions">
              <button type="button" className="btn ghost sm" onClick={() => void cancelSetup()} disabled={busy}>
                Cancel
              </button>
              <button type="submit" className="btn sm" disabled={busy}>
                {busy ? 'Checking…' : 'Turn on'}
              </button>
            </div>
          </div>
        </form>
      ) : null}

      {backend && !enrolling ? (
        <>
          {verifiedFactors.map((factor) => (
            <div
              key={factor.id}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 14, flexWrap: 'wrap' }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <Lock size={15} />
                {factor.name}
              </span>
              {confirmOff === factor.id ? (
                <span className="head-actions">
                  <button type="button" className="btn ghost sm" onClick={() => setConfirmOff('')} disabled={busy}>
                    Keep it
                  </button>
                  <button type="button" className="btn sm" onClick={() => void turnOff(factor.id)} disabled={busy}>
                    {busy ? 'Turning off…' : 'Confirm turn off'}
                  </button>
                </span>
              ) : (
                <button type="button" className="btn ghost sm" onClick={() => setConfirmOff(factor.id)} disabled={busy}>
                  <Trash2 size={14} />
                  Turn off
                </button>
              )}
            </div>
          ))}

          {!mfaEnabled ? (
            <div className="editor-foot">
              <div className="foot-right" />
              <button type="button" className="btn sm" onClick={() => void start()} disabled={busy}>
                {busy ? 'Starting…' : 'Set up authenticator app'}
              </button>
            </div>
          ) : null}

          {notice ? <p className="saved-note"><Check size={14} />{notice}</p> : null}
          {error ? <p className="form-note">{error}</p> : null}
          {mfaEnabled ? (
            <p className="settings-hint">
              Turning this off removes the code step at sign-in. Keep a backup of the setup key or
              your recovery access before you remove the app.
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  )
}

function SecurityPanel() {
  const { profile } = useProfile()
  const { updatePassword, session } = useSession()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [mfaCode, setMfaCode] = useState('')
  const [factors, setFactors] = useState<MfaFactorInfo[] | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState(false)
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)

  const reloadFactors = useCallback(async () => {
    if (!backend || !session) {
      setFactors([])
      return
    }
    const { data, error } = await backend.auth.mfa.listFactors()
    if (error) {
      setFactors([])
      return
    }
    setFactors(
      (data?.totp ?? []).map((factor) => ({
        id: factor.id,
        name: factor.friendly_name || 'Authenticator app',
        verified: factor.status === 'verified',
      })),
    )
  }, [session])

  useEffect(() => {
    void reloadFactors()
  }, [reloadFactors])

  const mfaEnabled = Boolean(factors?.some((factor) => factor.verified))

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const found: Record<string, string> = {}
    if (!current) found.current = 'Enter your current password.'
    const problem = passwordProblem(next)
    if (problem) found.next = problem
    if (confirm !== next) found.confirm = 'The two passwords don’t match.'
    if (mfaEnabled && !/^\d{6}$/.test(mfaCode.trim())) {
      found.mfa = 'Enter the 6-digit code from your authenticator app.'
    }
    setErrors(found)
    setSaved(false)
    setFailure('')
    if (Object.keys(found).length > 0) return

    setBusy(true)
    const result = await updatePassword(next, current, mfaEnabled ? mfaCode : undefined)
    setBusy(false)
    if (!result.ok) {
      setFailure(result.error ?? 'Could not save the new password.')
      return
    }
    setCurrent('')
    setNext('')
    setConfirm('')
    setMfaCode('')
    setSaved(true)
  }

  return (
    <div className="settings-stack">
      <section className="card settings-card">
        <div className="card-head">
          <h2 className="card-title">Password</h2>
          <span className="card-note">Last changed —</span>
        </div>
        <form onSubmit={submit} noValidate>
          <div className="field">
            <label htmlFor="security-current">Current password</label>
            <PasswordInput
              id="security-current"
              autoComplete="current-password"
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
            />
            {errors.current ? <p className="field-error">{errors.current}</p> : null}
          </div>
          <div className="field-grid">
            <div className="field">
              <label htmlFor="security-next">New password</label>
              <PasswordInput
                id="security-next"
                autoComplete="new-password"
                value={next}
                onChange={(event) => setNext(event.target.value)}
              />
              {errors.next ? <p className="field-error">{errors.next}</p> : null}
            </div>
            <div className="field">
              <label htmlFor="security-confirm">Confirm new password</label>
              <PasswordInput
                id="security-confirm"
                autoComplete="new-password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
              />
              {errors.confirm ? <p className="field-error">{errors.confirm}</p> : null}
            </div>
          </div>
          {mfaEnabled ? (
            <div className="field">
              <label htmlFor="security-mfa">Authenticator code</label>
              <input
                id="security-mfa"
                className="input mono"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="123456"
                value={mfaCode}
                onChange={(event) => setMfaCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              />
              {errors.mfa ? (
                <p className="field-error">{errors.mfa}</p>
              ) : (
                <p className="hint">Two-factor authentication is on, so changing the password asks for a code too.</p>
              )}
            </div>
          ) : null}
          <div className="editor-foot">
            <div className="foot-right">
              {saved ? (
                <Saved>Password updated.</Saved>
              ) : failure ? (
                <span className="form-note">{failure}</span>
              ) : (
                <span className="form-note">
                  You stay signed in here; other devices have to sign in again.
                </span>
              )}
            </div>
            <button type="submit" className="btn" disabled={busy}>
              <KeyRound size={16} />
              {busy ? 'Updating…' : 'Update password'}
            </button>
          </div>
        </form>
      </section>

      <TwoFactorSection factors={factors ?? []} mfaEnabled={mfaEnabled} reload={reloadFactors} />
    </div>
  )
}

function DomainPanel() {
  const { profile, save } = useProfile()
  const [value, setValue] = useState(profile.domain)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState('')
  const [toast, setToast] = useState('')

  useEffect(() => setValue(profile.domain), [profile.domain])

  const connect = (event: FormEvent) => {
    event.preventDefault()
    const next = value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')
    if (!DOMAIN_PATTERN.test(next)) {
      setError('Enter a domain like yourname.com.')
      return
    }
    setError('')
    save({ ...profile, domain: next, domainStatus: 'pending' })
  }

  const setStatus = (domainStatus: DomainStatus) => save({ ...profile, domainStatus })

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      window.setTimeout(() => setCopied(''), 1600)
    } catch {
      setToast('Copying is blocked in this browser — select the value and copy it by hand.')
    }
  }

  const records = [
    { type: 'CNAME', name: 'www', value: 'cname.leenkr.app', key: 'cname' },
    { type: 'A', name: '@', value: '76.76.21.21', key: 'a' },
    { type: 'TXT', name: '_leenkr', value: `leenkr-verify=${profile.username || 'username'}`, key: 'txt' },
  ]

  return (
    <section className="card settings-card">
      <div className="card-head">
        <h2 className="card-title">Custom domain</h2>
        {profile.domain ? (
          <span className={profile.domainStatus === 'connected' ? 'pill live' : 'pill'}>
            {profile.domainStatus === 'connected' ? 'Connected' : 'Waiting for DNS'}
          </span>
        ) : (
          <span className="card-note">Not connected</span>
        )}
      </div>
      <p className="tool-copy">
        Buy the domain wherever you like, then point it here. Leenkr keeps serving leenkr.app/
        {profile.username || 'username'} either way.
      </p>

      <form className="domain-form" onSubmit={connect} noValidate>
        <div className="field">
          <label htmlFor="domain-value">Your domain</label>
          <input
            id="domain-value"
            className="input"
            value={value}
            placeholder="yourname.com"
            spellCheck={false}
            onChange={(event) => setValue(event.target.value)}
          />
          {error ? <p className="field-error">{error}</p> : null}
        </div>
        <button type="submit" className="btn">
          {profile.domain ? 'Update domain' : 'Connect domain'}
        </button>
      </form>

      {profile.domain ? (
        <>
          <div className="dns">
            <div className="dns-head">
              <span>Type</span>
              <span>Name</span>
              <span>Value</span>
              <span />
            </div>
            {records.map((record) => (
              <div className="dns-row" key={record.key}>
                <span className="dns-type">{record.type}</span>
                <span className="mono dns-name">{record.name}</span>
                <span className="mono dns-value">{record.value}</span>
                <button
                  type="button"
                  className="icon-btn tiny"
                  aria-label={`Copy ${record.type} value`}
                  onClick={() => copy(record.value, record.key)}
                >
                  {copied === record.key ? <Check size={13} /> : <Copy size={13} />}
                </button>
              </div>
            ))}
          </div>

          <div className="editor-foot">
            <div className="foot-right">
              <span className="form-note">
                {profile.domainStatus === 'connected'
                  ? `Serving at ${profile.domain}.`
                  : 'DNS can take up to 24 hours. We check automatically once the records resolve.'}
              </span>
            </div>
            <div className="head-actions">
              {profile.domainStatus !== 'connected' ? (
                <button type="button" className="btn" onClick={() => setStatus('connected')}>
                  I’ve added the records
                </button>
              ) : (
                <button type="button" className="btn ghost" onClick={() => setStatus('pending')}>
                  Re-check DNS
                </button>
              )}
              <button
                type="button"
                className="btn ghost"
                onClick={() => save({ ...profile, domain: '', domainStatus: 'none' })}
              >
                <Trash2 size={15} />
                Remove
              </button>
            </div>
          </div>
        </>
      ) : null}

      {toast ? <p className="form-note">{toast}</p> : null}
    </section>
  )
}

function AppearancePanel() {
  const { profile, save } = useProfile()
  const { appearance } = profile
  const setAppearance = (patch: Partial<typeof appearance>) =>
    save({ ...profile, appearance: { ...appearance, ...patch } })

  return (
    <div className="settings-stack">
      <section className="card settings-card">
        <div className="card-head">
          <h2 className="card-title">Look</h2>
          <span className="card-note">leenkr.app/{profile.username || 'username'}</span>
        </div>
        <p className="tool-copy">The canvas and accent of your public page. Your studio stays as it is.</p>

        <div className="field">
          <label id="theme-label">Theme</label>
          <div className="option-row" role="group" aria-labelledby="theme-label">
            {PAGE_THEMES.map((theme) => (
              <button
                key={theme.key}
                type="button"
                className="option"
                aria-pressed={appearance.theme === theme.key}
                onClick={() => setAppearance({ theme: theme.key as PageTheme })}
              >
                <span
                  className="option-swatch"
                  style={{ background: theme.swatch, color: theme.ink }}
                >
                  Aa
                </span>
                <span className="option-label">
                  {theme.label}
                  {appearance.theme === theme.key ? <Check size={13} /> : null}
                </span>
                <span className="option-note">{theme.note}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label id="accent-label">Accent</label>
          <div className="swatch-row" role="group" aria-labelledby="accent-label">
            {PAGE_ACCENTS.map((accent) => (
              <button
                key={accent.key}
                type="button"
                className="swatch"
                style={{ background: accent.color }}
                aria-pressed={appearance.accent === accent.key}
                aria-label={accent.label}
                onClick={() => setAppearance({ accent: accent.key as PageAccent })}
              />
            ))}
          </div>
          <p className="hint">Used for buttons, the badge and product art on your page.</p>
        </div>
      </section>

      <section className="card settings-card">
        <div className="card-head">
          <h2 className="card-title">Motion</h2>
          <span className="card-note">Public page only</span>
        </div>
        <p className="tool-copy">
          Subtle, clean animation as your page loads and as visitors move between Products, Links and
          Connect. Anyone who prefers reduced motion gets none of it.
        </p>
        <div className="option-row" role="group" aria-label="Motion">
          {PAGE_MOTIONS.map((motion) => (
            <button
              key={motion.key}
              type="button"
              className="option"
              aria-pressed={appearance.motion === motion.key}
              onClick={() => setAppearance({ motion: motion.key as PageMotion })}
            >
              <span className={`option-motion motion-demo-${motion.key}`}>
                <span />
                <span />
                <span />
              </span>
              <span className="option-label">
                {motion.label}
                {appearance.motion === motion.key ? <Check size={13} /> : null}
              </span>
              <span className="option-note">{motion.note}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}

type LiveSubscription = {
  plan: string
  status: string
  current_period_end: string | null
  cancel_at_period_end: boolean
}

const PLAN_RANK: Record<string, number> = { free: 0, pro: 1, creator: 2 }

function PlanPanel() {
  const { session, refreshPlan } = useSession()
  const [offers, setOffers] = useState<Record<string, PlanOffer>>({})
  const [live, setLive] = useState<LiveSubscription | null>(null)
  const [checking, setChecking] = useState(false)

  const reload = useCallback(async () => {
    if (!backend || !session) {
      setLive(null)
      return
    }
    const { data } = await backend
      .from('subscriptions')
      .select('plan,status,current_period_end,cancel_at_period_end')
      .eq('owner_id', session.userId)
      .in('status', ['active', 'past_due'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    setLive((data as LiveSubscription | null) ?? null)
  }, [session])

  useEffect(() => {
    let alive = true
    void loadOffers().then((next) => alive && setOffers(next))
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  if (!session) {
    return (
      <section className="card settings-card">
        <p className="tool-copy">Sign in to see the plan this account is on.</p>
      </section>
    )
  }

  const current = session.plan
  const higher: { plan: PaidPlan; label: string }[] = [
    { plan: 'pro', label: 'Pro' },
    { plan: 'creator', label: 'Creator' },
  ].filter((item) => PLAN_RANK[item.plan] > PLAN_RANK[current]) as {
    plan: PaidPlan
    label: string
  }[]

  const end = live?.current_period_end ? new Date(live.current_period_end) : null
  const hasCheckout = higher.some((item) =>
    (['month', 'year'] as const).some(
      (interval) => offers[offerCode(item.plan, interval)]?.permalink,
    ),
  )

  const check = async () => {
    setChecking(true)
    await refreshPlan()
    await reload()
    setChecking(false)
  }

  return (
    <section className="card settings-card">
      <div className="card-head">
        <h2 className="card-title">Plan</h2>
        <span className={current === 'free' ? 'pill' : 'pill live'}>{PLAN_LABELS[current]}</span>
      </div>
      <p className="tool-copy">
        Gumroad bills the paid plans. Upgrade while signed in, so the purchase lands on this account.
      </p>

      {end ? (
        <p className="plan-note">
          {live?.cancel_at_period_end ? 'Access ends' : 'Renews'} on{' '}
          {end.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}.
        </p>
      ) : null}

      {higher.length > 0 ? (
        <div className="plan-list">
          {higher.map((item) => (
            <div className="plan-item" key={item.plan}>
              <div>
                <p className="plan-name">{item.label}</p>
                <p className="plan-limits">
                  {PLAN_LIMITS[item.plan].products} products,{' '}
                  {PLAN_LIMITS[item.plan].links === null
                    ? 'unlimited links'
                    : `${PLAN_LIMITS[item.plan].links} links`}
                </p>
              </div>
              <div className="plan-buttons">
                {(['month', 'year'] as const).map((interval) => {
                  const offer = offers[offerCode(item.plan, interval)]
                  const href = checkoutUrl(offer, { email: session.email, userId: session.userId })
                  if (!href) return null
                  return (
                    <a className="btn sm" key={interval} href={href}>
                      {interval === 'month' ? 'Monthly' : 'Yearly'}
                      {offer?.amountUsd ? ` $${offer.amountUsd}` : ''}
                    </a>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="plan-note">You are on the top plan. Thank you.</p>
      )}

      {higher.length > 0 && !hasCheckout ? (
        <p className="plan-note">Checkout is not connected yet. Add the Gumroad product links first.</p>
      ) : null}

      <div className="plan-actions">
        <a className="btn sm" href={GUMROAD_LIBRARY_URL} target="_blank" rel="noreferrer">
          Manage on Gumroad
        </a>
        <button type="button" className="btn sm" onClick={check} disabled={checking}>
          {checking ? 'Checking…' : 'Refresh status'}
        </button>
      </div>
    </section>
  )
}

export default function Settings() {
  const [section, setSection] = useState<SectionKey>('account')

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Studio</p>
          <h1 className="page-title">Settings</h1>
          <p className="page-sub">Your account, how you sign in, the domain and how your page looks.</p>
        </div>
      </header>

      <div className="settings-tabs" role="tablist" aria-label="Settings sections">
        {SECTIONS.map((item) => {
          const Icon = item.icon
          const active = section === item.key
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              id={`settings-tab-${item.key}`}
              aria-selected={active}
              aria-controls={`settings-panel-${item.key}`}
              className="settings-tab"
              onClick={() => setSection(item.key)}
            >
              <Icon size={16} strokeWidth={1.8} />
              {item.label}
            </button>
          )
        })}
      </div>

      <div
        className="settings-panel"
        role="tabpanel"
        id={`settings-panel-${section}`}
        aria-labelledby={`settings-tab-${section}`}
        tabIndex={0}
      >
        {section === 'account' ? <AccountPanel /> : null}
        {section === 'plan' ? <PlanPanel /> : null}
        {section === 'security' ? <SecurityPanel /> : null}
        {section === 'domain' ? <DomainPanel /> : null}
        {section === 'appearance' ? <AppearancePanel /> : null}
      </div>
    </div>
  )
}
