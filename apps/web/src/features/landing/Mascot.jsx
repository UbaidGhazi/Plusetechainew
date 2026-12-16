import { useId } from 'react'
import { cx } from '../../lib/cx.js'

/**
 * Deskavo's little helper on the corner of the dashboard: a soft blue-to-violet cloud with happy
 * closed eyes, that walks along the window's top edge as the page scrolls. Decorative only.
 */
export function Mascot({ className }) {
  // Own gradient id per copy: the desktop copy is display:none on phones, and a gradient inside a
  // hidden element would leave the phone copy without its colour.
  const body = `mascot-body-${useId().replace(/:/g, '')}`
  return (
    <div aria-hidden="true" className={cx('pointer-events-none', className)}>
      <svg viewBox="0 0 120 120" className="mascot relative size-full">
        <defs>
          <radialGradient id={body} gradientUnits="userSpaceOnUse" cx="48" cy="34" r="88">
            <stop offset="0%" className="mascot-s1" />
            <stop offset="35%" className="mascot-s2" />
            <stop offset="70%" className="mascot-s3" />
            <stop offset="100%" className="mascot-s4" />
          </radialGradient>
        </defs>
        <g fill={`url(#${body})`}>
          <circle cx="60" cy="62" r="30" />
          <circle cx="40" cy="46" r="16" />
          <circle cx="60" cy="38" r="17" />
          <circle cx="80" cy="46" r="16" />
          <circle cx="34" cy="68" r="15" />
          <circle cx="86" cy="68" r="15" />
          <circle cx="46" cy="86" r="14" />
          <circle cx="74" cy="86" r="14" />
          <ellipse cx="24" cy="76" rx="8" ry="6" />
          <ellipse cx="96" cy="76" rx="8" ry="6" />
          <ellipse className="mascot-foot" cx="48" cy="104" rx="8" ry="7" />
          <ellipse className="mascot-foot mascot-foot-r" cx="72" cy="104" rx="8" ry="7" />
        </g>
        <ellipse cx="46" cy="40" rx="10" ry="6" className="mascot-shine" />
        <g className="mascot-face" strokeWidth="3.4" strokeLinecap="round" fill="none">
          <path d="M42 63q6-7 12 0" />
          <path d="M66 63q6-7 12 0" />
          <path d="M54 74q6 5 12 0" strokeWidth="2.6" />
        </g>
        <ellipse cx="40" cy="72" rx="6" ry="3.5" className="mascot-blush" />
        <ellipse cx="80" cy="72" rx="6" ry="3.5" className="mascot-blush" />
      </svg>
    </div>
  )
}
