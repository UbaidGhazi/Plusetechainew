// The sign-in page on the tab that lets this account in: each tab accepts only its own roles
// (SIGN_IN_PORTALS). Seeded accounts: admin@… admins, sales@… lead staff, the rest businesses.
export const loginUrl = (email) =>
  `/login?as=${String(email).startsWith('admin@') ? 'admin' : String(email).startsWith('sales@') ? 'lead' : 'business'}`
