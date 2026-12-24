import { usePageMeta } from '../lib/seo.js'
import { DemosSection } from '../features/landing/DemosSection.jsx'

// /demos: the working demos (sample businesses, sample data) on their own page (website review,
// 16 Dec 2026). The assistants on /assistants link to
// their own demo here: #voice-demo, #website-demo, #whatsapp-demo.
export default function Demos() {
  usePageMeta('/demos')
  return <DemosSection level={1} />
}
