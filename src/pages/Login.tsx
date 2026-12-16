import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import AuthShell from '../components/AuthShell'
import PasswordInput from '../components/PasswordInput'
import { DEMO_PROFILE, useSession } from '../auth'
import { PASSWORD_MIN, passwordProblem } from '../lib/password'
import { hasBackend } from '../lib/supabase'
import { usePageTitle } from '../lib/title'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function Login() {
  usePageTitle('Sign in · Leenkr')
  const { signIn, mfaRequired, completeMfa, cancelMfa } = useSession()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    // A new step starts clean: drop the old step's errors and code.
    setCode('')
    setErrors({})
  }, [mfaRequired])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const found: Record<string, string> = {}
    if (!EMAIL_PATTERN.test(email.trim())) found.email = 'Enter a valid email address.'
    const passwordError = passwordProblem(password)
    if (passwordError) found.password = passwordError
    setErrors(found)
    if (Object.keys(found).length > 0) return

    setBusy(true)
    const result = await signIn(email, password)
    setBusy(false)
    if (!result.ok) {
      setErrors({ form: result.error ?? 'That email and password did not match.' })
      return
    }
    // The provider now shows the code step; the dashboard opens after it passes.
    if (result.needsMfa) return
    navigate('/dashboard')
  }

  const submitCode = async (event: FormEvent) => {
    event.preventDefault()
    if (!/^\d{6}$/.test(code.trim())) {
      setErrors({ form: 'Enter the 6-digit code from your authenticator app.' })
      return
    }
    setBusy(true)
    const result = await completeMfa(code)
    setBusy(false)
    if (!result.ok) {
      setErrors({ form: result.error ?? 'That code did not work. Try the next code.' })
      return
    }
    navigate('/dashboard')
  }

  if (mfaRequired) {
    return (
      <AuthShell
        eyebrow="Two-factor check"
        title="Enter your code"
        sub="Open your authenticator app and type the 6-digit code for Leenkr."
        footer={
          <button
            type="button"
            className="auth-forgot"
            style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }}
            onClick={() => {
              void cancelMfa()
              setPassword('')
            }}
          >
            Use a different account
          </button>
        }
      >
        <form className="auth-form" onSubmit={submitCode} noValidate>
          <div className="field">
            <label htmlFor="login-code">Authenticator code</label>
            <input
              id="login-code"
              className="input mono"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              autoFocus
              placeholder="123456"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          </div>

          {errors.form ? <p className="field-error">{errors.form}</p> : null}

          <button type="submit" className="btn auth-submit" disabled={busy}>
            {busy ? 'Checking…' : 'Verify and sign in'}
            <ArrowRight size={16} />
          </button>

          <p className="auth-hint">
            The code changes every 30 seconds. If it is rejected, wait for the next code.
          </p>
        </form>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      eyebrow="Welcome back"
      title="Sign in to your studio"
      sub="Pick up where you left off — your page, products and settings are where you left them."
      footer={
        <>
          New to Leenkr? <Link to="/signup">Create an account</Link>
        </>
      }
    >
      <form className="auth-form" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="login-email">Email</label>
          <input
            id="login-email"
            className="input"
            type="email"
            autoComplete="email"
            placeholder="you@studio.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          {errors.email ? <p className="field-error">{errors.email}</p> : null}
        </div>

        <div className="field">
          <label htmlFor="login-password">Password</label>
          <PasswordInput
            id="login-password"
            autoComplete="current-password"
            placeholder={`At least ${PASSWORD_MIN} characters`}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          {errors.password ? <p className="field-error">{errors.password}</p> : null}
          <Link className="auth-forgot" to="/forgot-password">
            Forgot password?
          </Link>
        </div>

        {errors.form ? <p className="field-error">{errors.form}</p> : null}

        <button type="submit" className="btn auth-submit" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
          <ArrowRight size={16} />
        </button>

        <p className="auth-hint">
          {hasBackend
            ? 'Your page, products and settings are saved to your account.'
            : `Any email and any ${PASSWORD_MIN}-character password signs you in — this demo runs on the ${DEMO_PROFILE.name} profile.`}
        </p>
      </form>
    </AuthShell>
  )
}
