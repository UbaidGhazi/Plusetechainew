import { cx } from '../../lib/cx.js'

const VARIANT = {
  primary: 'bg-dark-2 text-white hover:bg-dark-3 active:bg-dark-4',
  secondary: 'bg-page text-text border border-line-2 hover:bg-soft-2 active:bg-line-1',
  danger: 'bg-danger text-white hover:bg-danger/90 active:bg-danger/80',
}

const SIZE = {
  md: 'h-11 px-4 text-sm',
  icon: 'size-11 justify-center',
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  type = 'button',
  className,
  children,
  ...props
}) {
  return (
    <button
      type={type}
      {...props}
      disabled={loading || props.disabled}
      aria-busy={loading || undefined}
      className={cx(
        'a-colors inline-flex shrink-0 items-center gap-2 rounded-control font-medium',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue',
        'disabled:cursor-not-allowed disabled:opacity-50',
        VARIANT[variant],
        SIZE[size],
        className,
      )}
    >
      {loading && (
        <span
          aria-hidden="true"
          className="a-spin size-4 rounded-full border-2 border-current border-t-transparent"
        />
      )}
      {children}
    </button>
  )
}
