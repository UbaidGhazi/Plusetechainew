// Pulse chat widget loader (spec 7, 10). Client sites add:
//   <script src="https://<pulse>/widget.js" data-site-key="pk_..." async></script>
// It draws a launcher button in a shadow root (so the site's CSS cannot change it) and, on first
// open, an iframe with the chat panel served by Pulse. The panel's own page checks the site's
// domain; nothing secret is here. Escape or the panel's close button closes it, and focus returns
// to the launcher. Full screen below 640 px.

const CSS = `
:host { all: initial; }
.launcher { position: fixed; right: 20px; bottom: 20px; z-index: 2147483000; width: 56px; height: 56px;
  border: 0; border-radius: 9999px; background: #1C1D1F; color: #FFFFFF; cursor: pointer;
  display: grid; place-items: center; box-shadow: 0 12px 28px -12px rgb(16 17 18 / .45);
  animation: pop-in 250ms cubic-bezier(.2,.7,.2,1) both; }
.launcher:hover { background: #232529; }
.launcher:focus-visible { outline: 3px solid #266DF0; outline-offset: 3px; }
.launcher svg { width: 26px; height: 26px; }
.dot { position: absolute; top: 4px; right: 4px; width: 10px; height: 10px; border-radius: 9999px; background: #FF5B59; }
.dot::after { content: ""; position: absolute; inset: 0; border-radius: inherit; background: inherit;
  animation: ping 900ms ease-out 2 forwards; animation-delay: 400ms; }
.panel { position: fixed; right: 20px; bottom: 88px; z-index: 2147483000; width: 380px; height: min(620px, calc(100vh - 112px));
  border-radius: 12px; overflow: hidden; background: #FFFFFF; box-shadow: 0 24px 48px -16px rgb(16 17 18 / .35);
  transform-origin: bottom right; animation: panel-in 250ms cubic-bezier(.2,.7,.2,1) both; }
.panel[hidden] { display: none; }
.panel.closing { animation: panel-out 200ms ease-in forwards; }
.panel iframe { width: 100%; height: 100%; border: 0; display: block; }
@media (max-width: 639px) {
  .panel { inset: 0; width: 100%; height: 100%; border-radius: 0; }
}
@keyframes pop-in { from { opacity: 0; transform: scale(.8); } to { opacity: 1; transform: scale(1); } }
@keyframes ping { 0% { transform: scale(1); opacity: .7; } 100% { transform: scale(2.6); opacity: 0; } }
@keyframes panel-in { from { opacity: 0; transform: scale(.96); } to { opacity: 1; transform: scale(1); } }
@keyframes panel-out { from { opacity: 1; transform: scale(1); } to { opacity: 0; transform: scale(.96); } }
@media (prefers-reduced-motion: reduce) {
  .launcher, .panel, .panel.closing, .dot::after { animation: none; }
}
`

const ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>'

export function mount(script = document.currentScript) {
  const siteKey = script?.dataset?.siteKey
  if (!siteKey || document.getElementById('pulse-chat-widget')) return null
  const origin = new URL(script.src, document.baseURI).origin
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  const host = document.createElement('div')
  host.id = 'pulse-chat-widget'
  const root = host.attachShadow({ mode: 'open' })
  root.innerHTML = `<style>${CSS}</style>
    <button class="launcher" type="button" aria-label="Open chat" aria-expanded="false" aria-controls="pulse-chat-panel">
      ${ICON}<span class="dot" aria-hidden="true"></span>
    </button>
    <div class="panel" id="pulse-chat-panel" hidden></div>`
  document.body.appendChild(host)

  const launcher = root.querySelector('.launcher')
  const panel = root.querySelector('.panel')
  let iframe = null
  let open = false

  const post = (type) => iframe?.contentWindow?.postMessage({ type }, origin)

  function show() {
    if (!iframe) {
      iframe = document.createElement('iframe')
      iframe.title = 'Chat with an AI assistant'
      iframe.src = `${origin}/widget/frame?siteKey=${encodeURIComponent(siteKey)}`
      iframe.addEventListener('load', () => open && post('pulse:open'))
      panel.appendChild(iframe)
    }
    open = true
    panel.classList.remove('closing')
    panel.hidden = false
    launcher.setAttribute('aria-expanded', 'true')
    launcher.setAttribute('aria-label', 'Close chat')
    root.querySelector('.dot')?.remove()
    iframe.focus()
    post('pulse:open')
  }

  function hide() {
    if (!open) return
    open = false
    launcher.setAttribute('aria-expanded', 'false')
    launcher.setAttribute('aria-label', 'Open chat')
    const done = () => {
      if (!open) panel.hidden = true
    }
    if (reducedMotion) done()
    else {
      panel.classList.add('closing')
      setTimeout(done, 200)
    }
    launcher.focus()
  }

  launcher.addEventListener('click', () => (open ? hide() : show()))
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && open) hide()
  })
  // Messages from the panel: only from our own iframe and origin.
  window.addEventListener('message', (e) => {
    if (!iframe || e.source !== iframe.contentWindow || e.origin !== origin) return
    if (e.data?.type === 'pulse:close') hide()
  })

  return { show, hide, host }
}

if (typeof document !== 'undefined' && document.currentScript) mount()
