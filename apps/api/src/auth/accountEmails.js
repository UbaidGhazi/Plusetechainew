// Invitation and password-reset emails. Each holds a one-time link to /set-password; the link is
// the only way a password is set, so a password never travels by email. Sent through the same
// sender as lead alerts (Gmail SMTP, or .eml files in .data/mail-preview in local development).
// Addresses and links are never logged.

const ROLE_WORDS = {
  owner: 'manage your business on Deskavo: your leads, calls, chats and plan',
  business_staff: 'follow up the leads for your business on Deskavo',
  lead_staff: 'work Deskavo’s own leads',
  admin: 'run the Deskavo admin panel',
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

function email({ title, lines, link, button, footer }) {
  const text = [title, '', ...lines, '', `${button}: ${link}`, '', footer].join('\n')
  const html = `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#0f172a;max-width:560px">
<h2 style="margin:0 0 12px;color:#141342">${escapeHtml(title)}</h2>
${lines.map((l) => `<p style="margin:0 0 10px">${escapeHtml(l)}</p>`).join('')}
<p style="margin:20px 0"><a href="${escapeHtml(link)}" style="background:#266DF0;color:#fff;padding:11px 18px;border-radius:999px;text-decoration:none">${escapeHtml(button)}</a></p>
<p style="color:#475569;font-size:13px">${escapeHtml(footer)}</p>
</body></html>`
  return { text, html }
}

export function inviteEmail({ name, role, businessName, link, hours }) {
  const subject = businessName ? `Your Deskavo account for ${businessName}` : 'Your Deskavo account'
  return {
    subject,
    ...email({
      title: `Welcome to Deskavo, ${name}`,
      lines: [
        `An account has been made for you to ${ROLE_WORDS[role] ?? 'use Deskavo'}.`,
        'Choose your password with the button below. You then sign in with this email address and that password.',
      ],
      link,
      button: 'Set your password',
      footer: `The link works once and expires in ${hours} hours. If it has expired, ask Deskavo to send a new one.`,
    }),
  }
}

export function resetEmail({ name, link, hours }) {
  return {
    subject: 'Reset your Deskavo password',
    ...email({
      title: 'Reset your password',
      lines: [`Hi ${name}, someone asked to reset the password for your Deskavo account.`, 'If it was you, choose a new password with the button below.'],
      link,
      button: 'Choose a new password',
      footer: `The link works once and expires in ${hours === 1 ? '1 hour' : `${hours} hours`}. If you did not ask for this, ignore this email: your password stays the same.`,
    }),
  }
}

/** invite(userId) and reset(email): issue a link and send it. Never throws to the caller. */
export function createAccountMailer({ db, links, sender, appUrl, hours, log = () => {} }) {
  const base = String(appUrl ?? 'http://localhost:5173').replace(/\/+$/, '')
  const linkFor = (token) => `${base}/set-password?token=${encodeURIComponent(token)}`

  async function send(to, message, kind) {
    if (!sender) {
      log(`account email not sent (${kind}): no email sender is set up`)
      return false
    }
    try {
      await sender.send({ to, ...message })
      return true
    } catch (err) {
      log(`account email failed (${kind}): ${err?.responseCode ?? err?.code ?? 'error'}`)
      return false
    }
  }

  return {
    /** 'smtp' when emails really go out; 'preview' when they are only saved as local files. */
    mode: sender?.name ?? 'none',
    async invite(userId) {
      const { rows: [u] } = await db.query(
        `select u.id, u.email, u.name, u.role, u.status, t.name as "tenantName"
           from users u left join tenants t on t.id = u.tenant_id where u.id = $1`,
        [userId],
      )
      if (!u || u.status !== 'active') return false
      const token = await links.issue(db, u.id, 'invite')
      return send(u.email, inviteEmail({ name: u.name, role: u.role, businessName: u.tenantName, link: linkFor(token), hours: hours.invite }), 'invite')
    },
    async reset(emailAddress) {
      const { rows: [u] } = await db.query(`select id, email, name, status from users where email = $1`, [String(emailAddress).trim().toLowerCase()])
      if (!u || u.status !== 'active') return false // same answer to the visitor either way
      const token = await links.issue(db, u.id, 'reset')
      return send(u.email, resetEmail({ name: u.name, link: linkFor(token), hours: hours.reset }), 'reset')
    },
  }
}
