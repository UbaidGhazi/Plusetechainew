import { createContext, useContext } from 'react'

// Placeholder until Section 5 (real session from the API via an HTTP-only cookie).
// In dev only, VITE_DEV_ROLE=staff|admin fakes a signed-in user so placeholder pages can be viewed.
// This is UX only: the API enforces every permission.
const devRole = import.meta.env.DEV ? import.meta.env.VITE_DEV_ROLE : undefined
const defaultUser = devRole ? { role: devRole } : null

const AuthContext = createContext({ user: null })

export function AuthProvider({ user = defaultUser, children }) {
  return <AuthContext.Provider value={{ user }}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  return useContext(AuthContext)
}
