import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Sparkles, Trash2 } from 'lucide-react'
import ProductDialog from '../components/ProductDialog'
import UpgradePrompt from '../components/UpgradePrompt'
import { useSession } from '../auth'
import { PLAN_LABELS, PLAN_LIMITS } from '../lib/plans'
import { formatBytes, hostOf, priceLabel, useProfile, type Product } from '../store'

export default function Products() {
  const { profile, save } = useProfile()
  const { session } = useSession()
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Product | null>(null)

  const plan = session?.plan ?? 'free'
  const limit = PLAN_LIMITS[plan].products
  const atCap = profile.products.length >= limit
  const higherPlan = plan !== 'creator'

  const openNew = () => {
    if (atCap) return
    setEditing(null)
    setOpen(true)
  }

  const openEdit = (product: Product) => {
    setEditing(product)
    setOpen(true)
  }

  const onSave = (product: Product) => {
    const exists = profile.products.some((item) => item.id === product.id)
    save({
      ...profile,
      products: exists
        ? profile.products.map((item) => (item.id === product.id ? product : item))
        : [...profile.products, product],
    })
    setOpen(false)
    setEditing(null)
  }

  const remove = (id: string) =>
    save({ ...profile, products: profile.products.filter((item) => item.id !== id) })

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Your page · section one</p>
          <h1 className="page-title">Products</h1>
          <p className="page-sub">
            Anything you sell — kits, downloads, paid work. Visitors only see this when the Products tab is
            open.
          </p>
        </div>
        <div className="head-actions">
          {atCap ? (
            higherPlan ? (
              <Link className="btn" to="/#pricing">
                <Sparkles size={16} />
                Upgrade for more
              </Link>
            ) : null
          ) : (
            <button type="button" className="btn" onClick={openNew}>
              <Plus size={16} />
              New product
            </button>
          )}
        </div>
      </header>

      {atCap ? (
        <UpgradePrompt
          title={`${PLAN_LABELS[plan]} plan limit reached — ${limit} products`}
          note={
            plan === 'creator'
              ? 'Fifty products is the largest catalogue on Leenkr today. Remove one to make room for another.'
              : plan === 'pro'
                ? 'Creator lifts the cap to 50 products and is $9/month (₦13,500). Everything you have now stays live.'
                : 'Pro lifts the cap to 10 products and is $4/month (₦6,000); Creator lifts it to 50 at $9/month.'
          }
          cta={higherPlan}
        />
      ) : null}

      <div className="card">
        <div className="card-head">
          <h2 className="card-title">Listed products</h2>
          <span className="card-note">
            {profile.products.length} of {limit}{' '}
            {profile.products.length === 1 ? 'product' : 'products'}
          </span>
        </div>

        {profile.products.length === 0 ? (
          <div className="empty-panel">
            No products yet.{' '}
            <button type="button" className="link-btn" onClick={openNew}>
              Add your first one
            </button>
            .
          </div>
        ) : (
          <ul className="item-list">
            {profile.products.map((product) => (
              <li className="item-row product-row" key={product.id}>
                <span className="item-art product-thumb">
                  {product.image ? (
                    <img src={product.image} alt="" />
                  ) : (
                    product.title.charAt(0).toUpperCase() || 'P'
                  )}
                </span>
                <span className="item-main">
                  <span className="item-title">{product.title}</span>
                  <span className="item-sub">
                    {product.category} · {priceLabel(product)} ·{' '}
                    {product.fulfilment === 'external'
                      ? `External · ${hostOf(product.externalUrl ?? '') || 'no link set'}`
                      : product.fileName
                        ? `${product.fileName}${product.fileSize ? ` (${formatBytes(product.fileSize)})` : ''}`
                        : 'No file attached'}
                    {product.purchases > 0 ? ` · ${product.purchases} sold` : ''}
                  </span>
                </span>
                <button type="button" className="btn ghost sm" onClick={() => openEdit(product)}>
                  Edit
                </button>
                <button
                  type="button"
                  className="trash"
                  onClick={() => remove(product.id)}
                  aria-label={`Remove ${product.title}`}
                >
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <ProductDialog
        open={open}
        product={editing}
        onClose={() => {
          setOpen(false)
          setEditing(null)
        }}
        onSave={onSave}
      />
    </div>
  )
}
