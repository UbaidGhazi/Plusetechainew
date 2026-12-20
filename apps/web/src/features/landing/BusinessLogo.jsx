import maple from '../../assets/business-logos/maple.svg'
import harbour from '../../assets/business-logos/harbour.svg'
import smile from '../../assets/business-logos/smile.svg'
import northside from '../../assets/business-logos/northside.svg'
import { cx } from '../../lib/cx.js'

// Logos for the fictional businesses in the dashboard section (landing premium pass, 20 Dec 2026):
// Maple Grove Realty (a maple leaf under a roof), Harbour Group (waves under a sun), Bright Smile
// Dental (a smiling tooth) and Northside Plumbing (a drop and a wrench). Drawn for this page; none
// belongs to a real company. Same rounded square for all, so sizes and alignment match.
// Decorative: the business name is always written beside it.

const LOGOS = { maple, harbour, smile, northside }

export function BusinessLogo({ id, className = 'size-14' }) {
  const src = LOGOS[id]
  if (!src) return null
  return <img src={src} alt="" aria-hidden="true" width="56" height="56" decoding="async" className={cx('shrink-0 rounded-[30%] shadow-[0_6px_16px_-8px_rgb(16_17_18/0.45)]', className)} />
}
