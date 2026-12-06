import { useEffect } from 'react'

// /demo/client-site (dev and staging builds only): stands in for a client's own website, with the
// chat widget embedded exactly as a client would add it. The site key is public, not a secret;
// the seeded demo key allows localhost.
const SITE_KEY = import.meta.env.VITE_DEMO_SITE_KEY || 'pk_demo_maple_7f3a2c91'

export default function DemoClientSite() {
  useEffect(() => {
    const script = document.createElement('script')
    script.src = '/widget.js'
    script.async = true
    script.dataset.siteKey = SITE_KEY
    document.body.appendChild(script)
    return () => {
      script.remove()
      document.getElementById('pulse-chat-widget')?.remove()
    }
  }, [])

  return (
    <section aria-labelledby="demo-title" className="space-y-6">
      <p className="rounded-control border border-line-2 bg-page px-3 py-2 text-sm text-text-2">
        Test page: this stands in for a client&rsquo;s website. The chat button at the bottom right is the real widget, loaded with:
        <code className="mt-1 block overflow-x-auto font-mono text-xs text-text">
          {`<script src="/widget.js" data-site-key="${SITE_KEY}" async></script>`}
        </code>
      </p>
      <div className="space-y-3 rounded-card border border-line-1 bg-page p-6">
        <h1 id="demo-title" className="font-display text-3xl font-semibold text-text-strong">
          Maple Grove Realty
        </h1>
        <p className="max-w-prose text-text-2">
          Helping families buy and sell homes in the Maple Grove area. Have a question? Open the chat to get answers from our approved FAQs,
          or leave your details and a team member will follow up.
        </p>
      </div>
    </section>
  )
}
