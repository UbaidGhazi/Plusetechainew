import { useRef } from 'react'
import { cx } from '../../lib/cx.js'

/**
 * Accessible tabs (WAI-ARIA tablist): arrow keys, Home and End move between tabs, and only the
 * chosen tab is in the tab order. The chosen tab is kept by the caller (the page keeps it in the URL).
 */
export function TenantTabs({ tabs, value, onChange, idPrefix, children }) {
  const listRef = useRef(null)
  const index = tabs.findIndex((t) => t.key === value)

  const onKeyDown = (e) => {
    const last = tabs.length - 1
    const next = { ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last }[e.key]
    if (next === undefined) return
    e.preventDefault()
    onChange(tabs[next].key)
    listRef.current?.querySelectorAll('[role="tab"]')[next]?.focus()
  }

  return (
    <div>
      <div ref={listRef} role="tablist" aria-label="Tenant settings" onKeyDown={onKeyDown} className="flex gap-1 overflow-x-auto border-b border-line-1">
        {tabs.map((t) => (
          <button
            key={t.key}
            id={`${idPrefix}-tab-${t.key}`}
            type="button"
            role="tab"
            aria-selected={t.key === value}
            aria-controls={`${idPrefix}-panel-${t.key}`}
            tabIndex={t.key === value ? 0 : -1}
            onClick={() => onChange(t.key)}
            className={cx(
              'a-colors -mb-px min-h-11 shrink-0 border-b-2 px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-blue',
              t.key === value ? 'border-blue text-text-strong' : 'border-transparent text-text-2 hover:text-text',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${idPrefix}-panel-${value}`}
        aria-labelledby={`${idPrefix}-tab-${value}`}
        tabIndex={0}
        className="pt-6 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue"
      >
        {children}
      </div>
    </div>
  )
}
