import { useEffect, useState } from 'react'

// What a person adds to their authenticator app when they set up two-step sign-in: a QR code to
// scan, the same key in groups of four to type instead, and a link that opens the app on a phone.
// The code is drawn here in the browser: the key goes to no other service.

const groups = (secret) => secret.match(/.{1,4}/g)?.join(' ') ?? secret

/** Loaded only on this step. Shows nothing if it cannot be drawn: the key below still works. */
function QrCode({ uri }) {
  const [src, setSrc] = useState(null)
  useEffect(() => {
    let current = true
    import('qrcode')
      .then(({ default: QRCode }) => QRCode.toString(uri, { type: 'svg', margin: 4, errorCorrectionLevel: 'M' }))
      .then((svg) => current && setSrc(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`))
      .catch(() => {})
    return () => {
      current = false
    }
  }, [uri])
  return src ? <img src={src} alt="QR code to scan with your authenticator app" className="mx-auto size-52 rounded-control bg-white" /> : null
}

export function MfaSecret({ secret, uri }) {
  return (
    <div className="space-y-3 rounded-control border border-line-2 bg-soft p-4 text-sm">
      <ol className="list-decimal space-y-1 pl-5 text-text">
        <li>Open your authenticator app and add an account.</li>
        <li>Scan this QR code with it. If you cannot scan, choose to enter a setup key and type the key below (time-based).</li>
        <li>Enter the 6-digit code the app shows.</li>
      </ol>
      <QrCode uri={uri} />
      <p>
        <span className="block text-xs font-medium text-text-2">Setup key (only if you cannot scan)</span>
        <code className="mt-1 block font-mono text-base tracking-wider break-all text-text-strong" aria-label={`Setup key ${secret.split('').join(' ')}`}>
          {groups(secret)}
        </code>
      </p>
      <a href={uri} className="inline-flex min-h-11 items-center font-medium text-blue-ink underline-offset-4 hover:underline">
        On this phone? Open in your authenticator app
      </a>
    </div>
  )
}
