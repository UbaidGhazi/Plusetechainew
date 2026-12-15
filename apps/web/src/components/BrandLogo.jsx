import mark from '../assets/deskavo-mark.png'
import { cx } from '../lib/cx.js'

export const BRAND_NAME = 'Deskavo'

/**
 * Deskavo logo: the D speech-bubble mark and the name in Sora Bold, navy as in the brand file.
 * The mark is decorative; the name is the text, so screen readers hear "Deskavo" once.
 * onDark: the mark sits on a white tile and the name turns white (dark footer).
 * compact: below 640 px only the mark shows (the name stays for screen readers).
 * tile: the mark sits on a white rounded tile, so it stays clear on the sky-blue hero.
 */
export function BrandLogo({ className, size = 'md', onDark = false, compact = false, tile = false }) {
  const img = <img src={mark} alt="" aria-hidden="true" width="142" height="128" className={size === 'lg' ? 'h-8 w-auto' : 'h-7 w-auto'} />
  return (
    <span className={cx('inline-flex items-center', size === 'lg' ? 'gap-2.5' : 'gap-2', className)}>
      {onDark ? (
        <span className="grid place-items-center rounded-[10px] bg-page p-1.5">{img}</span>
      ) : tile ? (
        <span className="grid size-10 place-items-center rounded-[12px] border border-white/80 bg-page shadow-[0_4px_12px_-4px_rgb(20_19_66/0.3)]">
          <img src={mark} alt="" aria-hidden="true" width="142" height="128" className="h-6 w-auto" />
        </span>
      ) : (
        img
      )}
      <span className={cx('brand-word', size === 'lg' ? 'text-2xl' : 'text-xl', onDark && 'brand-word-light', compact && 'max-sm:sr-only')}>
        {BRAND_NAME}
      </span>
    </span>
  )
}
