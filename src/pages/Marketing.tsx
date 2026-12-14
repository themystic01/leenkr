import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, Check, Inbox, Link2, Package } from 'lucide-react'
import { MarketingLayout } from '../components/marketing/SiteChrome'
import { useSession } from '../auth'
import { isHandleAvailable } from '../lib/api'
import { checkoutUrl, loadOffers, offerCode, type BillingInterval, type PlanOffer } from '../lib/billing'
import { cleanHandle, isReservedHandle } from '../lib/handle'
import { usePageTitle } from '../lib/title'

type PlanKey = 'free' | 'pro' | 'creator'

const PLANS: {
  key: PlanKey
  name: string
  monthly: string
  yearly: string
  cadence: Record<BillingInterval, string>
  blurb: string
  features: string[]
  featured: boolean
}[] = [
  {
    key: 'free',
    name: 'Free',
    monthly: '$0',
    yearly: '$0',
    cadence: { month: 'no card needed', year: 'no card needed' },
    blurb: 'A page that looks like you made it, with your first products on it.',
    features: [
      '6 products',
      '10 links',
      'Product cards link to your own checkout',
      'Page inbox, profile and appearance',
    ],
    featured: false,
  },
  {
    key: 'pro',
    name: 'Pro',
    monthly: '$4',
    yearly: '$48',
    cadence: { month: '≈ ₦6,000 a month', year: '≈ ₦72,000 a year' },
    blurb: 'Room for a bigger catalogue and links that never run out.',
    features: ['10 products', 'Unlimited links', 'Everything in Free'],
    featured: true,
  },
  {
    key: 'creator',
    name: 'Creator',
    monthly: '$9',
    yearly: '$108',
    cadence: { month: '≈ ₦13,500 a month', year: '≈ ₦162,000 a year' },
    blurb: 'For a catalogue that keeps growing and a page that has to keep up.',
    features: ['50 products', 'Unlimited links', 'Up to five pages', 'Everything in Pro'],
    featured: false,
  },
]

const FEATURES = [
  {
    icon: Package,
    tone: 'sky',
    title: 'Product cards that sell',
    copy: 'Image, name, price and a button. The buyer finishes where the product already lives.',
  },
  {
    icon: Link2,
    tone: 'blush',
    title: 'A shelf for everything else',
    copy: 'Writing, videos, press and socials sit one tap away, under the shop.',
  },
  {
    icon: Inbox,
    tone: 'butter',
    title: 'An inbox on the page',
    copy: 'Email, bookings and collab requests land beside the work, not in a comment thread.',
  },
]

const FAQ = [
  {
    q: 'What do I get on Free?',
    a: 'Six products and ten links, the page inbox, and every appearance setting. No card, no trial clock.',
  },
  {
    q: 'Can I use my own domain?',
    a: 'Yes. Keep leenkr.app/yourname, or point a domain you own at the page. The address stays yours on every plan.',
  },
  {
    q: 'What happens if I stop paying?',
    a: 'Your page is not deleted. Write to hey@leenkr.app before the plan ends and we will move it to Free with you.',
  },
  {
    q: 'How do people find the page?',
    a: 'Share leenkr.app/yourname anywhere a link goes: bio, messages, a QR code, your own site. The page also installs like an app.',
  },
]

type HandleState = 'idle' | 'short' | 'checking' | 'free' | 'taken' | 'reserved'

function availabilityLine(handle: string, state: HandleState) {
  switch (state) {
    case 'short':
      return 'Use at least 3 characters.'
    case 'checking':
      return `Checking leenkr.app/${handle}…`
    case 'free':
      return `leenkr.app/${handle} is available.`
    case 'taken':
      return `leenkr.app/${handle} is taken. Try another.`
    case 'reserved':
      return 'That name is not available.'
    default:
      return 'Free to start. No card needed.'
  }
}

/** A small mock of a public page, drawn with divs so there is no image to load. */
function PagePreview() {
  return (
    <div className="mk-frame" aria-hidden="true">
      <div className="mk-frame-bar">
        <span className="mk-frame-dot" />
        <span className="mk-frame-dot" />
        <span className="mk-frame-dot" />
        <span className="mk-frame-url">leenkr.app/amastudio</span>
      </div>

      <div className="mk-frame-body">
        <div className="mk-pv-head">
          <span className="mk-pv-avatar">A</span>
          <span className="mk-pv-id">
            <span className="mk-pv-name">
              Ama Studio
              <span className="mk-pv-badge" />
            </span>
            <span className="mk-pv-handle">@amastudio</span>
          </span>
        </div>

        <p className="mk-pv-bio">Prints, notes and studio work. Made in Lagos.</p>

        <div className="mk-pv-product">
          <span className="mk-pv-thumb" />
          <span className="mk-pv-product-body">
            <span className="mk-pv-product-name">Studio notes</span>
            <span className="mk-pv-product-price">$12</span>
          </span>
          <span className="mk-pv-product-btn">Buy</span>
        </div>

        <div className="mk-pv-links">
          <span className="mk-pv-link">Writing<ArrowRight size={12} /></span>
          <span className="mk-pv-link">Portfolio<ArrowRight size={12} /></span>
          <span className="mk-pv-link">Newsletter<ArrowRight size={12} /></span>
        </div>
      </div>
    </div>
  )
}

function PricingSection() {
  const { session } = useSession()
  const [interval, setInterval] = useState<BillingInterval>('month')
  const [offers, setOffers] = useState<Record<string, PlanOffer>>({})

  useEffect(() => {
    let alive = true
    void loadOffers().then((next) => alive && setOffers(next))
    return () => {
      alive = false
    }
  }, [])

  return (
    <section className="mk-section mk-pricing" id="pricing">
      <p className="mk-kicker">Pricing</p>
      <h2 className="mk-h2">Start free. Upgrade when the catalogue grows.</h2>
      <p className="mk-section-lede">
        Every page begins on Free with six products and ten links. Pro and Creator add room for more —
        nothing else is held back behind a paid plan.
      </p>

      <div className="mk-billing-toggle" role="group" aria-label="Billing period">
        {(['month', 'year'] as BillingInterval[]).map((value) => (
          <button
            key={value}
            type="button"
            className="btn sm"
            aria-pressed={interval === value}
            onClick={() => setInterval(value)}
          >
            {value === 'month' ? 'Monthly' : 'Yearly'}
          </button>
        ))}
      </div>

      <div className="mk-price-grid">
        {PLANS.map((plan) => {
          const offer =
            plan.key === 'free' ? undefined : offers[offerCode(plan.key, interval)]
          const href =
            plan.key === 'free'
              ? null
              : checkoutUrl(offer, { email: session?.email, userId: session?.userId })
          return (
            <article className={plan.featured ? 'mk-price hot' : 'mk-price'} key={plan.name}>
              <div className="mk-price-top">
                <p className="mk-price-name">{plan.name}</p>
                {plan.featured ? <span className="mk-price-tag">Most popular</span> : null}
              </div>
              <p className="mk-price-amount">
                {interval === 'year' ? plan.yearly : plan.monthly}
                <span>/{interval === 'year' ? 'year' : 'month'}</span>
              </p>
              <p className="mk-price-cadence">{plan.cadence[interval]}</p>
              <p className="mk-price-blurb">{plan.blurb}</p>
              <ul className="mk-price-list">
                {plan.features.map((feature) => (
                  <li key={feature}>
                    <Check size={14} />
                    {feature}
                  </li>
                ))}
              </ul>
              <div className="mk-price-cta">
                {plan.key === 'free' ? (
                  <Link className="btn sm" to="/signup">
                    Start free
                  </Link>
                ) : session && href ? (
                  <a className="btn sm" href={href}>
                    Upgrade to {plan.name}
                    <ArrowRight size={14} />
                  </a>
                ) : (
                  <Link
                    className="btn sm"
                    to={session ? '/settings' : `/signup?plan=${plan.key}&interval=${interval}`}
                  >
                    {session ? 'Set up billing' : `Get ${plan.name}`}
                    <ArrowRight size={14} />
                  </Link>
                )}
              </div>
            </article>
          )
        })}
      </div>

      <div className="mk-price-foot">
        <Link className="btn dark" to="/signup">
          Create your page — free
          <ArrowRight size={16} />
        </Link>
        <p className="mk-price-note">
          Yearly billing is twelve months upfront: $48 on Pro, $108 on Creator. Gumroad charges in US
          dollars and adds any tax at checkout; the naira figures are estimates.
        </p>
      </div>
    </section>
  )
}

export default function Marketing() {
  usePageTitle('Leenkr — one link for everything you make')
  const navigate = useNavigate()
  const [handle, setHandle] = useState('')
  const [handleState, setHandleState] = useState<HandleState>('idle')

  useEffect(() => {
    if (!handle) {
      setHandleState('idle')
      return
    }
    if (handle.length < 3) {
      setHandleState('short')
      return
    }
    if (isReservedHandle(handle)) {
      setHandleState('reserved')
      return
    }

    setHandleState('checking')
    let alive = true
    const timer = window.setTimeout(() => {
      void isHandleAvailable(handle).then((free) => {
        if (alive) setHandleState(free ? 'free' : 'taken')
      })
    }, 420)

    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [handle])

  return (
    <MarketingLayout>
      <section className="mk-hero">
        <div className="mk-hero-inner">
          <div className="mk-hero-copy">
            <p className="mk-hero-badge">
              <span className="mk-dot" />
              The studio is live
            </p>

            <h1 className="mk-h1">
              Everything you make,
              <br />
              in <span className="mk-hl">one link</span>.
            </h1>

            <p className="mk-lede">
              Products with real prices, your writing and videos, and a way to reach you — one page
              instead of a long list of links.
            </p>

            <form
              className="mk-claim"
              onSubmit={(event) => {
                event.preventDefault()
                // the handle is picked up again on the onboarding step
                navigate(handle ? `/signup?handle=${encodeURIComponent(handle)}` : '/signup')
              }}
            >
              <span className="mk-claim-prefix">leenkr.app/</span>
              <input
                className="mk-claim-input"
                type="text"
                name="handle"
                placeholder="yourname"
                aria-label="Your username"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                value={handle}
                onChange={(event) => setHandle(cleanHandle(event.target.value))}
              />
              <button className="mk-claim-btn" type="submit">
                Claim
              </button>
            </form>

            <p className={`mk-claim-status is-${handleState}`} aria-live="polite">
              {availabilityLine(handle, handleState)}
            </p>

            <Link className="mk-hero-link" to="/nzagha">
              See a real page
              <ArrowRight size={15} />
            </Link>
          </div>

          <div className="mk-hero-art">
            <PagePreview />
            <div className="mk-stat" aria-hidden="true">
              <p className="mk-stat-label">This week</p>
              <p className="mk-stat-row">
                <span>Views</span>
                <b>128</b>
              </p>
              <p className="mk-stat-row">
                <span>Clicks</span>
                <b>24</b>
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="mk-proof" aria-label="What it costs to start">
        <div className="mk-proof-inner">
          <span>Free to start</span>
          <span>No card</span>
          <span>One minute to set up</span>
          <span>Your own domain</span>
        </div>
      </section>

      <section className="mk-band mk-band-paper">
        <div className="mk-band-inner">
          <header className="mk-band-head">
            <p className="mk-kicker">What the page does</p>
            <h2 className="mk-h2">Built for the whole catalogue, not just the bio.</h2>
          </header>

          <div className="mk-trio">
            {FEATURES.map((item) => {
              const Icon = item.icon
              return (
                <article key={item.title}>
                  <span className={`mk-tile t-${item.tone}`}>
                    <Icon size={17} />
                  </span>
                  <h3>{item.title}</h3>
                  <p>{item.copy}</p>
                </article>
              )
            })}
          </div>
        </div>
      </section>

      <section className="mk-band">
        <div className="mk-band-inner">
          <header className="mk-band-head">
            <p className="mk-kicker">One page</p>
            <h2 className="mk-h2">Three jobs, one address.</h2>
            <p className="mk-section-lede">
              A visitor sees the shop first, then the work, then a way to talk to you. No second app,
              no extra tab.
            </p>
          </header>

          <div className="mk-panels">
            <article className="mk-panel sky">
              <h3>Products</h3>
              <p>The shop opens first, with prices and a button on every card.</p>
              <div className="mk-mini">
                <span className="mk-mini-row">
                  <span className="mk-mini-thumb" />
                  Studio notes
                  <b>$12</b>
                </span>
                <span className="mk-mini-row">
                  <span className="mk-mini-thumb" />
                  Print set
                  <b>$40</b>
                </span>
              </div>
            </article>

            <article className="mk-panel blush">
              <h3>Links</h3>
              <p>Writing, videos, press and socials, kept tidy under the shop.</p>
              <div className="mk-mini">
                <span className="mk-mini-row">Writing<ArrowRight size={12} /></span>
                <span className="mk-mini-row">Portfolio<ArrowRight size={12} /></span>
                <span className="mk-mini-row">Newsletter<ArrowRight size={12} /></span>
              </div>
            </article>

            <article className="mk-panel butter">
              <h3>Inbox</h3>
              <p>Messages, bookings and collabs land on the page itself.</p>
              <div className="mk-mini">
                <span className="mk-mini-bubble">Can I stock your prints?</span>
                <span className="mk-mini-field">Send a message</span>
              </div>
            </article>
          </div>
        </div>
      </section>

      <PricingSection />

      <section className="mk-faq-band">
        <div className="mk-faq-block">
          <header>
            <p className="mk-kicker">Questions</p>
            <h2 className="mk-h2">The short answers.</h2>
            <p className="mk-section-lede">
              Still unsure? Write to{' '}
              <a href="mailto:hey@leenkr.app">hey@leenkr.app</a> and a person replies.
            </p>
          </header>

          <div className="mk-faq-list">
            {FAQ.map((item) => (
              <div className="mk-faq-item" key={item.q}>
                <h3>{item.q}</h3>
                <p>{item.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mk-close">
        <div className="mk-close-inner">
          <div className="mk-close-panel">
            <h2 className="mk-h2">
              Your next customer is <span className="mk-hl-light">one link</span> away.
            </h2>
            <p className="mk-lede">
              Put your products, your links and your inbox on a page that looks like you made it.
            </p>
            <Link className="btn dark mk-pill" to="/signup">
              Create your page — free
              <ArrowRight size={16} />
            </Link>
            <p className="mk-close-note">Free to start. No card. One minute to set up.</p>
          </div>
        </div>
      </section>
    </MarketingLayout>
  )
}
