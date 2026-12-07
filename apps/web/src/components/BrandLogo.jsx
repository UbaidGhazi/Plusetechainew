import mark from '../assets/deskavo-mark.png'
import { cx } from '../lib/cx.js'

export const BRAND_NAME = 'Deskavo'

/**
 * Deskavo logo: the D speech-bubble mark and the name in Sora Bold, navy as in the brand file.
 * The mark is decorative; the name is the text, so screen readers hear "Deskavo" once.
 * onDark: the mark sits on a white tile and the name turns white (dark footer).
 * compact: below 640 px only the mark shows (the name stays for screen readers).
 */
export function BrandLogo({ className, size = 'md', onDark = false, compact = false }) {
  const img = <img src={mark} alt="" aria-hidden="true" width="142" height="128" className={size === 'lg' ? 'h-8 w-auto' : 'h-7 w-auto'} />
  return (
    <span className={cx('inline-flex items-center', size === 'lg' ? 'gap-2.5' : 'gap-2', className)}>
      {onDark ? <span className="grid place-items-center rounded-[10px] bg-page p-1.5">{img}</span> : img}
      <span className={cx('brand-word', size === 'lg' ? 'text-2xl' : 'text-xl', onDark && 'brand-word-light', compact && 'max-sm:sr-only')}>
        {BRAND_NAME}
      </span>
    </span>
  )
}
