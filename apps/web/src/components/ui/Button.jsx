import { buttonClasses } from './buttonStyles.js'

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
      className={buttonClasses({ variant, size, className })}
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
