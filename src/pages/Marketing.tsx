import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, Check } from 'lucide-react'
import { MarketingLayout } from '../components/marketing/SiteChrome'
import { useSession } from '../auth'
import { checkoutUrl, loadOffers, offerCode, type BillingInterval, type PlanOffer } from '../lib/billing'
import { cleanHandle } from '../lib/handle'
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
              <p className="mk-price-name">{plan.name}</p>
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
        <Link className="btn" to="/signup">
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

  return (
    <MarketingLayout>
      <section className="mk-hero">
        <div className="mk-hero-inner">
          <div className="mk-hero-title">
            <h1 className="mk-h1">
              Everything you make,
              <br /> behind <span className="mk-hl">one link</span>
            </h1>
          </div>

          <p className="mk-lede">
            Leenkr turns a long bio link into one page: your products with real prices, your writing and
            videos, and a way to reach you — one section at a time.
          </p>

          <form
            className="mk-claim"
            onSubmit={(event) => {
              event.preventDefault()
              // the handle is picked up again on the onboarding step
              navigate(handle ? `/signup?handle=${encodeURIComponent(handle)}` : '/signup')
            }}
          >
            <input
              className="mk-claim-input"
              type="text"
              name="handle"
              placeholder="enter your username"
              aria-label="Your username"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={handle}
              onChange={(event) => setHandle(cleanHandle(event.target.value))}
            />
            <button className="mk-claim-btn" type="submit">
              Claim your link
            </button>
          </form>

          <p className="mk-trust">Start free. Takes one minute to set up.</p>
        </div>
      </section>

      <PricingSection />

      <section className="mk-close">
        <div className="mk-close-inner">
          <h2 className="mk-h2">Your next customer is one link away</h2>
          <p className="mk-lede">
            Put your products, your links and your inbox on a page that looks like you made it.
          </p>
          <Link className="btn dark" to="/signup">
            Create your page — free
            <ArrowRight size={16} />
          </Link>
        </div>
      </section>
    </MarketingLayout>
  )
}
