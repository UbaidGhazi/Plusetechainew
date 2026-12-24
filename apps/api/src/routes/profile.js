import { USER_ROLES, fieldErrors, profileUpdateSchema } from '@pulse/shared'
import { sendError } from '../errors.js'

// My profile, for everyone who can sign in: their own details, sign-in facts, their leads in short
// and what they did last. Only ever the signed-in person's own row; role and email are changed by
// an admin, not here.

export default async function profileRoutes(app) {
  const { db } = app
  const config = { access: USER_ROLES }

  async function view(request) {
    const { id } = request.user
    // Only businesses this person can still see.
    const inScope = request.scope.all ? '' : 'and business_id = any($2::uuid[])'
    const params = request.scope.all ? [id] : [id, request.scope.businessIds]
    const [{ rows: [user] }, { rows: [leads] }, { rows: activity }] = await db.together((q) => Promise.all([q.query(
      `select name, email, role, status, mfa_enabled as "mfaEnabled", notify_email as "notifyEmail",
              created_at as "createdAt", last_sign_in_at as "lastSignInAt"
         from users where id = $1`,
      [id],
    ), q.query(
      `select count(*)::int as owned, count(*) filter (where status = 'booked')::int as booked from leads where owner_id = $1 ${inScope}`,
      params,
    ), q.query(
      `select id, action, level, details, created_at as "createdAt" from activity_log
        where actor_id = $1 ${inScope && `and (business_id is null or business_id = any($2::uuid[]))`}
        order by created_at desc, id desc limit 6`,
      params,
    )]))
    return {
      ...user,
      createdAt: new Date(user.createdAt).toISOString(),
      lastSignInAt: user.lastSignInAt ? new Date(user.lastSignInAt).toISOString() : null,
      leads,
      activity: activity.map((a) => ({ ...a, id: Number(a.id), createdAt: new Date(a.createdAt).toISOString() })),
    }
  }

  app.get('/api/profile', { config }, view)

  app.patch('/api/profile', { config }, async (request, reply) => {
    const parsed = profileUpdateSchema.safeParse(request.body ?? {})
    if (!parsed.success) return sendError(reply, 422, { fieldErrors: fieldErrors(parsed.error) })
    const { name = null, notifyEmail = null } = parsed.data
    await db.query('update users set name = coalesce($2, name), notify_email = coalesce($3, notify_email) where id = $1', [request.user.id, name, notifyEmail])
    return view(request)
  })
}
