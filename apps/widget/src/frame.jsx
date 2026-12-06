import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './frame.css'
import { ChatPanel } from './ChatPanel.jsx'

// Iframe page entry. The site key comes from the page URL; the API has already checked the
// embedding site's domain before serving this page.
const siteKey = new URLSearchParams(location.search).get('siteKey') ?? ''
// The message holds nothing private, and the client site's origin is not known here.
const close = () => window.parent.postMessage({ type: 'pulse:close' }, '*')

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ChatPanel siteKey={siteKey} onClose={close} />
  </StrictMode>,
)
