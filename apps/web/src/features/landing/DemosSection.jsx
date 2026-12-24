import { FREE_DEMOS } from '@pulse/shared/siteCopy/freeDemos.js'
import { buttonClasses } from '../../components/ui/buttonStyles.js'
import { VoiceDemo } from '../demos/free/VoiceDemo.jsx'
import { WebsiteChat, WhatsAppChat } from '../demos/free/DeskavoChat.jsx'
import { Reveal } from './Reveal.jsx'

// /demos, the one demo page (free mode, approved 21 Dec 2026, after Bland's voice carousel): call
// Deskavo's receptionist in any of its four voices, and chat with Deskavo on its website widget and
// on WhatsApp. Nothing here calls an AI or speech service, so a visit costs nothing. The old
// per-product demo pages redirect here.

export function DemosSection({ level = 2 }) {
  const Heading = `h${level}`
  return (
    <section id="demos" aria-labelledby="demos-title" className="demos-sky -mt-17 scroll-mt-16 pt-17">
      <div className="mx-auto max-w-6xl px-4 pt-16 pb-24 md:px-10 md:pt-24">
        <div className="text-center">
          <Reveal as="p" index={0} className="inline-block rounded-pill bg-page/60 px-3.5 py-1 text-sm font-medium text-blue-ink">
            {FREE_DEMOS.tag}
          </Reveal>
          <Reveal as={Heading} index={1} id="demos-title" className="mx-auto mt-5 max-w-3xl text-[2.6rem] leading-[1.02] font-semibold tracking-[-0.045em] text-balance text-dark-1 sm:text-6xl lg:text-[4.25rem]">
            {FREE_DEMOS.headline}
          </Reveal>
          <Reveal as="p" index={2} className="mx-auto mt-5 max-w-2xl text-[17px] leading-[1.55] text-text/80 sm:text-xl">
            {FREE_DEMOS.sub}
          </Reveal>
        </div>

        <div id="voice-demo" className="mt-12 scroll-mt-24 rounded-[32px] bg-page p-5 shadow-[0_40px_80px_-40px_rgb(20_19_66/0.35)] sm:p-8 md:mt-14 lg:p-12">
          <VoiceDemo />
        </div>

        <div className="mt-6 grid grid-cols-1 gap-6 md:mt-7 md:grid-cols-2 md:items-stretch md:gap-7">
          <WebsiteChat />
          <WhatsAppChat />
        </div>

        <div className="mt-10 flex flex-col items-center gap-4 text-center">
          <a href="/demo" className={buttonClasses({ variant: 'brand' })}>{FREE_DEMOS.request}</a>
        </div>
      </div>
    </section>
  )
}
