import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { backend, hasBackend } from './lib/supabase'
import {
  MFA_RULE,
  RESET_RULE,
  SIGN_UP_RULE,
  SIGN_IN_RULE,
  blockedFor,
  clearAttempts,
  recordFailure,
  waitLabel,
} from './lib/throttle'

export type Plan = 'free' | 'pro' | 'creator'

export type Session = {
  email: string
  /** The name typed at sign-up, so onboarding does not ask for it twice. */
  name?: string
  plan: Plan
  onboarded: boolean
  userId: string
}

type AuthUser = { id: string; email?: string; user_metadata?: { name?: string } }

const SESSION_KEY = 'leenkr.session.v1'

// There is no backend configured, so every sign-in lands on the same demo creator.
export const DEMO_PROFILE = {
  name: 'Ada Obi',
  username: 'adaobi',
  email: 'hello@leenkr.app',
  bio: 'Designer and builder. I make calm interfaces for loud ideas, and sell the kits that come out of the work.',
}

function onboardedKey(userId: string) {
  return `leenkr.onboarded.${userId}`
}

function readOnboarded(userId: string): boolean {
  try {
    return localStorage.getItem(onboardedKey(userId)) === '1'
  } catch {
    return false
  }
}

function rememberOnboarded(userId: string) {
  try {
    localStorage.setItem(onboardedKey(userId), '1')
  } catch {
    // Storage blocked — onboarding still finishes for this visit.
  }
}

function loadSession(): Session | null {
  if (hasBackend) return null
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<Session>
    if (typeof parsed.email !== 'string' || !parsed.email) return null
    return {
      email: parsed.email,
      plan: parsed.plan === 'pro' || parsed.plan === 'creator' ? parsed.plan : 'free',
      onboarded: Boolean(parsed.onboarded),
      userId: 'demo',
    }
  } catch {
    return null
  }
}

export type AuthResult = { ok: boolean; error?: string; needsConfirmation?: boolean; needsMfa?: boolean }

type Auth = {
  session: Session | null
  /** False while a stored Supabase session is still being restored. */
  ready: boolean
  signIn: (email: string, password: string) => Promise<AuthResult>
  /** True after a correct password on an account with an authenticator app: the code is still needed. */
  mfaRequired: boolean
  completeMfa: (code: string) => Promise<AuthResult>
  cancelMfa: () => Promise<void>
  signUp: (email: string, password: string, name?: string) => Promise<AuthResult>
  resetPassword: (email: string) => Promise<AuthResult>
  updatePassword: (password: string, currentPassword?: string, mfaCode?: string) => Promise<AuthResult>
  finishOnboarding: () => void
  /** Re-asks the database for the plan, after a Gumroad purchase. */
  refreshPlan: () => Promise<void>
  signOut: () => void
}

const SessionContext = createContext<Auth | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(() => loadSession())
  const [ready, setReady] = useState(!hasBackend)
  const [mfaRequired, setMfaRequired] = useState(false)
  // Holds the user who passed the password step until the authenticator code is verified.
  const pendingUser = useRef<AuthUser | null>(null)
  // Auth events fired by our own calls are ignored; those calls set state themselves.
  const quiet = useRef(0)

  // A Supabase user is onboarded once their page exists, or once this browser
  // has already walked them through the setup.
  const readSession = useCallback(async (user: AuthUser): Promise<Session> => {
    let onboarded = readOnboarded(user.id)
    // The plan is an entitlement the database owns: account_plan() is the only
    // thing that answers it, never a client-stored value.
    let plan: Plan = 'free'
    if (backend) {
      const [pageRead, planRead] = await Promise.all([
        onboarded
          ? Promise.resolve({ data: null })
          : backend.from('pages').select('id').eq('owner_id', user.id).maybeSingle(),
        backend.rpc('account_plan', { p_owner: user.id }),
      ])
      onboarded = onboarded || Boolean(pageRead.data)
      if (planRead.data === 'pro' || planRead.data === 'creator') plan = planRead.data
    }
    return {
      email: user.email ?? '',
      name: user.user_metadata?.name ?? '',
      plan,
      onboarded,
      userId: user.id,
    }
  }, [])

  // Sets the app session, unless the account has a verified authenticator app
  // and this token is still at the password-only level. In that case the user
  // stays pending until completeMfa() applies the code. Returns true when the
  // code is still needed.
  const applyUser = useCallback(
    async (user: AuthUser | null): Promise<boolean> => {
      if (!user) {
        pendingUser.current = null
        setMfaRequired(false)
        setSession(null)
        setReady(true)
        return false
      }
      if (backend) {
        const { data: assurance } = await backend.auth.mfa.getAuthenticatorAssuranceLevel()
        if (
          assurance &&
          assurance.nextLevel === 'aal2' &&
          assurance.currentLevel !== 'aal2'
        ) {
          pendingUser.current = user
          setSession(null)
          setMfaRequired(true)
          setReady(true)
          return true
        }
      }
      pendingUser.current = null
      setMfaRequired(false)
      setSession(await readSession(user))
      setReady(true)
      return false
    },
    [readSession],
  )

  useEffect(() => {
    if (!backend) {
      setReady(true)
      return
    }

    backend.auth
      .getSession()
      .then(({ data }) => applyUser(data.session?.user ?? null))
      .catch(() => setReady(true))

    const { data: subscription } = backend.auth.onAuthStateChange((event, next) => {
      if (quiet.current > 0) return
      // Signing in and out is handled by the actions themselves; this keeps a
      // refreshed or revoked token in step with the UI. INITIAL_SESSION and
      // SIGNED_IN are what a confirmation link produces on the way back in.
      if (
        event === 'INITIAL_SESSION' ||
        event === 'SIGNED_IN' ||
        event === 'TOKEN_REFRESHED' ||
        event === 'SIGNED_OUT'
      ) {
        void applyUser(next?.user ?? null)
      }
    })

    return () => {
      subscription.subscription.unsubscribe()
    }
  }, [applyUser])

  // The demo build keeps its session on this device, as before.
  useEffect(() => {
    if (hasBackend) return
    try {
      if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session))
      else localStorage.removeItem(SESSION_KEY)
    } catch {
      // Storage blocked — the session still holds for this visit.
    }
  }, [session])

  const signIn = useCallback(
    async (email: string, password: string): Promise<AuthResult> => {
      if (!backend) {
        setSession({ email: email.trim(), plan: 'free', onboarded: true, userId: 'demo' })
        return { ok: true }
      }

      const key = `signin:${email.trim().toLowerCase()}`
      const wait = blockedFor(key, SIGN_IN_RULE)
      if (wait > 0) {
        return { ok: false, error: `Too many sign-in attempts. Try again in ${waitLabel(wait)}.` }
      }

      quiet.current++
      const { data, error } = await backend.auth.signInWithPassword({
        email: email.trim(),
        password,
      })
      quiet.current--
      if (error) {
        recordFailure(key, SIGN_IN_RULE)
        return { ok: false, error: error.message }
      }
      clearAttempts(key)
      if (!data.user) return { ok: true }
      const needsMfa = await applyUser(data.user)
      return { ok: true, needsMfa }
    },
    [applyUser],
  )

  const completeMfa = useCallback(
    async (code: string): Promise<AuthResult> => {
      if (!backend) {
        return { ok: false, error: 'Two-factor authentication is not available in the demo.' }
      }
      const user = pendingUser.current
      if (!user) return { ok: false, error: 'Sign in with your email and password first.' }
      const trimmed = code.trim()
      if (!/^\d{6}$/.test(trimmed)) {
        return { ok: false, error: 'Enter the 6-digit code from your authenticator app.' }
      }
      const key = `mfa:${user.id}`
      const wait = blockedFor(key, MFA_RULE)
      if (wait > 0) {
        return { ok: false, error: `Too many code attempts. Try again in ${waitLabel(wait)}.` }
      }
      const { data: factors, error: listError } = await backend.auth.mfa.listFactors()
      if (listError) return { ok: false, error: listError.message }
      const factor = factors.totp.find((item) => item.status === 'verified')
      if (!factor) return { ok: false, error: 'No authenticator app is set up for this account.' }
      quiet.current++
      const { error } = await backend.auth.mfa.challengeAndVerify({
        factorId: factor.id,
        code: trimmed,
      })
      quiet.current--
      if (error) {
        recordFailure(key, MFA_RULE)
        return { ok: false, error: error.message }
      }
      clearAttempts(key)
      await applyUser(user)
      return { ok: true }
    },
    [applyUser],
  )

  const cancelMfa = useCallback(async () => {
    pendingUser.current = null
    setMfaRequired(false)
    if (backend) await backend.auth.signOut()
  }, [])

  const signUp = useCallback(
    async (email: string, password: string, name?: string): Promise<AuthResult> => {
      const displayName = name?.trim() || undefined
      if (!backend) {
        setSession({ email: email.trim(), name: displayName, plan: 'free', onboarded: false, userId: 'demo' })
        return { ok: true }
      }

      const key = `signup:${email.trim().toLowerCase()}`
      const wait = blockedFor(key, SIGN_UP_RULE)
      if (wait > 0) {
        return { ok: false, error: `Too many sign-up attempts. Try again in ${waitLabel(wait)}.` }
      }

      const { data, error } = await backend.auth.signUp({
        email: email.trim(),
        password,
        // The confirmation link must come back to the app, not to Supabase's
        // default page. This path has to be on the project's redirect allowlist.
        // The name rides in the user's metadata so onboarding can prefill it.
        options: {
          emailRedirectTo: `${window.location.origin}/onboarding`,
          data: { name: displayName },
        },
      })
      if (error) {
        recordFailure(key, SIGN_UP_RULE)
        return { ok: false, error: error.message }
      }
      clearAttempts(key)
      // With email confirmation on, there is no session until the link is used.
      if (!data.session || !data.user) return { ok: true, needsConfirmation: true }

      setSession(await readSession(data.user))
      return { ok: true }
    },
    [readSession],
  )

  const resetPassword = useCallback(async (email: string): Promise<AuthResult> => {
    if (!backend) return { ok: false, error: 'Password reset isn’t available right now.' }
    const key = `reset:${email.trim().toLowerCase()}`
    const wait = blockedFor(key, RESET_RULE)
    if (wait > 0) {
      return { ok: false, error: `Too many reset requests. Try again in ${waitLabel(wait)}.` }
    }
    const { error } = await backend.auth.resetPasswordForEmail(email.trim(), {
      // The recovery link comes back to a page that can set a new password.
      redirectTo: `${window.location.origin}/reset-password`,
    })
    if (error) {
      recordFailure(key, RESET_RULE)
      return { ok: false, error: error.message }
    }
    clearAttempts(key)
    return { ok: true }
  }, [])

  const updatePassword = useCallback(
    async (password: string, currentPassword?: string, mfaCode?: string): Promise<AuthResult> => {
      if (!backend) return { ok: false, error: 'Password changes aren’t available right now.' }
      // A signed-in change has to prove the old password; a recovery link has none.
      if (currentPassword !== undefined) {
        if (!session?.email) return { ok: false, error: 'Sign in again to change your password.' }
        quiet.current++
        const { error: mismatch } = await backend.auth.signInWithPassword({
          email: session.email,
          password: currentPassword,
        })
        quiet.current--
        if (mismatch) return { ok: false, error: 'That current password is not right.' }
        // A password sign-in drops the level back to aal1. An account with an
        // authenticator app must pass the code again before the password can change.
        const { data: assurance } = await backend.auth.mfa.getAuthenticatorAssuranceLevel()
        if (assurance && assurance.nextLevel === 'aal2' && assurance.currentLevel !== 'aal2') {
          const code = (mfaCode ?? '').trim()
          if (!/^\d{6}$/.test(code)) {
            return {
              ok: false,
              error: 'Enter the 6-digit code from your authenticator app to change your password.',
            }
          }
          const key = `mfa:${session.userId}`
          const wait = blockedFor(key, MFA_RULE)
          if (wait > 0) {
            return { ok: false, error: `Too many code attempts. Try again in ${waitLabel(wait)}.` }
          }
          const { data: factors, error: listError } = await backend.auth.mfa.listFactors()
          if (listError) return { ok: false, error: listError.message }
          const factor = factors.totp.find((item) => item.status === 'verified')
          if (!factor) return { ok: false, error: 'No authenticator app is set up for this account.' }
          const { error: codeError } = await backend.auth.mfa.challengeAndVerify({
            factorId: factor.id,
            code,
          })
          if (codeError) {
            recordFailure(key, MFA_RULE)
            return { ok: false, error: codeError.message }
          }
          clearAttempts(key)
        }
      }
      quiet.current++
      const { data, error } = await backend.auth.updateUser({ password })
      quiet.current--
      if (error) return { ok: false, error: error.message }
      // A reset should also end any session someone else may still be holding.
      await backend.auth.signOut({ scope: 'others' })
      if (data.user) setSession(await readSession(data.user))
      return { ok: true }
    },
    [readSession, session?.email, session?.userId],
  )

  const finishOnboarding = useCallback(() => {
    setSession((current) => {
      if (!current) return current
      rememberOnboarded(current.userId)
      return { ...current, onboarded: true }
    })
  }, [])

  const refreshPlan = useCallback(async () => {
    if (!backend || !session) return
    const { data } = await backend.rpc('account_plan', { p_owner: session.userId })
    const plan: Plan = data === 'pro' || data === 'creator' ? data : 'free'
    setSession((current) =>
      current && current.userId === session.userId ? { ...current, plan } : current,
    )
  }, [session])

  const signOut = useCallback(() => {
    if (backend) void backend.auth.signOut()
    pendingUser.current = null
    setMfaRequired(false)
    setSession(null)
  }, [])

  const value = useMemo(
    () => ({
      session,
      ready,
      signIn,
      mfaRequired,
      completeMfa,
      cancelMfa,
      signUp,
      resetPassword,
      updatePassword,
      finishOnboarding,
      refreshPlan,
      signOut,
    }),
    [
      session,
      ready,
      signIn,
      mfaRequired,
      completeMfa,
      cancelMfa,
      signUp,
      resetPassword,
      updatePassword,
      finishOnboarding,
      refreshPlan,
      signOut,
    ],
  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession() {
  const store = useContext(SessionContext)
  if (!store) throw new Error('useSession must be used inside SessionProvider')
  return store
}
