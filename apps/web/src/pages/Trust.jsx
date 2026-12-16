import { useEffect } from 'react'
import { useLocation } from 'react-router'
import { usePageMeta } from '../lib/seo.js'
import { TrustSection } from '../features/landing/TrustSection.jsx'

// /trust: privacy and your data, support, plans and billing on their own page (website review,
// 16 Dec 2026). The footer links to each group (#your-data, #support, #billing).
export default function Trust() {
  usePageMeta('/trust')
  const { hash } = useLocation()
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [hash])
  return <TrustSection level={1} />
}
