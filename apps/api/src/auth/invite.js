/**
 * Sends someone's invitation (a one-time link to set their password) and says what happened:
 * 'sent' (emailed), 'preview' (email is not set up: saved as a file in .data/mail-preview, local
 * development only), or 'not_sent' (no sender, or the send failed). The admin can send it again
 * from Users once email works. The address is never logged.
 */
export async function sendInvite(app, userId, logLine = () => {}, role = 'user') {
  if (!app.accountMailer) {
    logLine(`${role} invite email not sent: no email sender is set up`)
    return 'not_sent'
  }
  const ok = await app.accountMailer.invite(userId)
  if (!ok) return 'not_sent'
  return app.accountMailer.mode === 'smtp' ? 'sent' : 'preview'
}
