// What a person adds to their authenticator app when they set up two-step sign-in: the setup key,
// in groups of four so it can be typed, and a link that opens the app on a phone. No QR code
// library is added; every authenticator app accepts the key typed in.

const groups = (secret) => secret.match(/.{1,4}/g)?.join(' ') ?? secret

export function MfaSecret({ secret, uri }) {
  return (
    <div className="space-y-3 rounded-control border border-line-2 bg-soft p-4 text-sm">
      <ol className="list-decimal space-y-1 pl-5 text-text">
        <li>Open your authenticator app and add an account.</li>
        <li>Choose to enter a setup key, and type the key below (time-based).</li>
        <li>Enter the 6-digit code the app shows.</li>
      </ol>
      <p>
        <span className="block text-xs font-medium text-text-2">Setup key</span>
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
