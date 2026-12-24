import { GROWTH } from '@pulse/shared/siteCopy/growth.js'
import { ComingSoon } from '../landing/PlanStatus.jsx'
import { buttonClasses } from '../../components/ui/buttonStyles.js'

/** Landing page: one line that leads to /growthos. */
export function GrowthBanner() {
  const b = GROWTH.banner
  return (
    <section aria-labelledby="growth-banner-title" className="bg-page px-4 py-10 md:px-12 md:py-14">
      <div className="price-cta mx-auto flex max-w-6xl flex-col gap-5 rounded-[24px] border-[0.5px] border-line-3 p-6 md:flex-row md:items-center md:justify-between md:gap-10 md:p-10">
        <div>
          <ComingSoon className="mb-3" />
          <h2 id="growth-banner-title" className="text-2xl font-semibold tracking-[-0.03em] text-balance text-navy md:text-3xl">{b.title}</h2>
          <p className="mt-2 max-w-2xl text-text-2">{b.text}</p>
        </div>
        <a href="/growthos" className={buttonClasses({ variant: 'brand', className: 'self-start md:self-auto' })}>{b.cta}</a>
      </div>
    </section>
  )
}
