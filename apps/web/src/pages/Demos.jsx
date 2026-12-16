import { usePageMeta } from '../lib/seo.js'
import { DemosSection } from '../features/landing/DemosSection.jsx'

// /demos: the working demos (sample businesses, sample data) on their own page (website review,
// 16 Dec 2026). Each card opens /solutions/<slug>/demo.
export default function Demos() {
  usePageMeta('/demos')
  return <DemosSection level={1} />
}
