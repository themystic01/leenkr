import { ArrowUpRight, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'

type Props = {
  title: string
  note: string
  /** Hide the plans link when there is no higher plan to point at. */
  cta?: boolean
}

export default function UpgradePrompt({ title, note, cta = true }: Props) {
  return (
    <div className="upgrade-prompt">
      <span className="upgrade-mark">
        <Sparkles size={16} />
      </span>
      <div className="upgrade-text">
        <p className="upgrade-title">{title}</p>
        <p className="upgrade-note">{note}</p>
      </div>
      {cta ? (
        <Link className="btn sm" to="/#pricing">
          See plans
          <ArrowUpRight size={14} />
        </Link>
      ) : null}
    </div>
  )
}
