// Title row of each dashboard page: heading, one line about the page, and its actions on the right.
export function PageHeader({ id, title, description, actions, children }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 id={id} className="font-display text-2xl font-bold text-text-strong">
          {title}
        </h1>
        {description && <p className="mt-1 max-w-prose text-sm text-text-2">{description}</p>}
        {children}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
