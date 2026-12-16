import { useState, type FormEvent } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { hostOf, type LinkItem } from '../store'

export function LinksEditor({
  items,
  onAdd,
  onRemove,
  addDisabled = false,
}: {
  items: LinkItem[]
  onAdd: (item: Omit<LinkItem, 'id'>) => void
  onRemove: (id: string) => void
  /** The plan's link cap is reached, so the add form is replaced by a prompt. */
  addDisabled?: boolean
}) {
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!title.trim()) return
    const nextUrl = url.trim() || 'https://example.com'
    if (!/^https?:\/\/[^\s]+$/i.test(nextUrl)) {
      setError('Use a full link that starts with https://')
      return
    }
    setError('')
    onAdd({ title: title.trim(), url: nextUrl })
    setTitle('')
    setUrl('')
  }

  return (
    <>
      <ul className="item-list">
        {items.map((item) => (
          <li className="item-row" key={item.id}>
            <span className="item-main">
              <span className="item-title">{item.title}</span>
              <span className="item-sub">{hostOf(item.url)}</span>
            </span>
            <button type="button" className="trash" onClick={() => onRemove(item.id)} aria-label="Remove link">
              <Trash2 size={15} />
            </button>
          </li>
        ))}
        {items.length === 0 ? <li className="empty-panel">No links yet. Add one below.</li> : null}
      </ul>

      {addDisabled ? null : (
      <form className="add-form" onSubmit={submit}>
        <input
          className="input"
          placeholder="Link title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <input
          className="input"
          type="url"
          placeholder="https://"
          value={url}
          onChange={(e) => {
            setError('')
            setUrl(e.target.value)
          }}
        />
        <button className="btn ghost sm" type="submit">
          <Plus size={15} />
          Add link
        </button>
        {error ? <p className="field-error">{error}</p> : null}
      </form>
      )}
    </>
  )
}
