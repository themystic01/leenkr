import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, Check } from 'lucide-react'
import { MarketingLayout } from '../components/marketing/SiteChrome'
import { cleanHandle } from '../lib/handle'
import { usePageTitle } from '../lib/title'

const PLANS = [
  {
    name: 'Free',
    amount: '$0',
    cadence: 'no card needed',
    blurb: 'A page that looks like you made it, with your first products on it.',
    features: [
      '6 products',
      '10 links',
      'Products link to your checkout elsewhere',
      'Page inbox, profile and appearance',
    ],
    featured: false,
  },
  {
    name: 'Pro',
    amount: '$4',
    cadence: '₦6,000 a month',
    blurb: 'Take the money on the page instead of sending people away.',
    features: [
      '10 products',
      'Unlimited links',
      'Sell directly on Leenkr',
      'Checkout, file delivery and earnings',
    ],
    featured: true,
  },
  {
    name: 'Creator',
    amount: '$9',
    cadence: '₦13,500 a month',
    blurb: 'For a catalogue that keeps growing and a shop that has to keep up.',
    features: ['50 products', 'Unlimited links', 'Sell directly on Leenkr', 'Everything in Pro'],
    featured: false,
  },
]

function PricingSection() {
  return (
    <section className="mk-section mk-pricing" id="pricing">
      <p className="mk-kicker">Pricing</p>
      <h2 className="mk-h2">Start free. Pay when you start selling.</h2>
      <p className="mk-section-lede">
        Every page begins on Free with six products and ten links. Pro and Creator add room, and the checkout
        itself — selling directly on Leenkr is a paid-plan feature.
      </p>

      <div className="mk-price-grid">
        {PLANS.map((plan) => (
          <article className={plan.featured ? 'mk-price hot' : 'mk-price'} key={plan.name}>
            <p className="mk-price-name">{plan.name}</p>
            <p className="mk-price-amount">
              {plan.amount}
              <span>/month</span>
            </p>
            <p className="mk-price-cadence">{plan.cadence}</p>
            <p className="mk-price-blurb">{plan.blurb}</p>
            <ul className="mk-price-list">
              {plan.features.map((feature) => (
                <li key={feature}>
                  <Check size={14} />
                  {feature}
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>

      <div className="mk-price-foot">
        <Link className="btn" to="/signup">
          Create your page — free
          <ArrowRight size={16} />
        </Link>
        <p className="mk-price-note">
          Yearly billing is twelve months upfront: $48 on Pro, $108 on Creator — ₦72,000 and ₦162,000. Prices
          include 7.5% VAT.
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
              <br />
              behind <span className="mk-hl">one link</span>
            </h1>
          </div>

          <p className="mk-lede">
            Leenkr turns a long bio link into a page that sells: your products with real prices, your writing
            and videos, and a way to reach you — one section at a time.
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
