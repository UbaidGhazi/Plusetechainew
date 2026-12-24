import mark from '../assets/deskavo-mark.svg'
import markDark from '../assets/deskavo-mark-dark.svg'
import { cx } from '../lib/cx.js'

export const BRAND_NAME = 'Deskavo'
export const BRAND_BY = 'by Pulse Tech AI'
export const BRAND_FULL = `${BRAND_NAME} ${BRAND_BY}`

/**
 * Deskavo logo (17 Dec 2026): the D speech-bubble mark in sky blue to blue with a peach sound bar,
 * and the name in Sora Bold, navy, with "by Pulse Tech AI" under it (24 Dec 2026). The mark is decorative; the name is the text, so screen readers
 * hear "Deskavo" once.
 * onDark: the name turns white (navy footer); the mark needs no tile there.
 * compact: below 640 px only the mark shows (the name stays for screen readers).
 * markOnly: just the mark (the dashboard's icons-only menu).
 * tile: the darker mark (blue to navy), with no background, so it stays clear on the sky-blue hero.
 */
export function BrandLogo({ className, size = 'md', onDark = false, compact = false, markOnly = false, tile = false }) {
  const img = <img src={mark} alt="" aria-hidden="true" width="46" height="56" className={size === 'lg' ? 'h-9 w-auto' : 'h-8 w-auto'} />
  return (
    <span className={cx('inline-flex items-center', size === 'lg' ? 'gap-2.5' : 'gap-2', className)}>
      {tile ? (
        <img src={markDark} alt="" aria-hidden="true" width="46" height="56" className="h-9 w-auto drop-shadow-[0_4px_10px_rgb(20_19_66/0.25)]" />
      ) : (
        img
      )}
      <span className={cx('flex flex-col gap-1', compact && 'max-sm:sr-only', markOnly && 'sr-only')}>
        <span className={cx('brand-word', size === 'lg' ? 'text-2xl' : 'text-xl', onDark && 'brand-word-light')}>{BRAND_NAME}</span>{' '}
        <span className={cx('text-[11px] leading-none font-medium whitespace-nowrap', onDark ? 'text-white/75' : 'text-navy/80')}>{BRAND_BY}</span>
      </span>
    </span>
  )
}
