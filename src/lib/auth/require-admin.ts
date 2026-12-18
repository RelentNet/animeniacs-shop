import 'server-only'
import { getCurrentUser } from '@/lib/auth/get-current-user'

/**
 * Defense-in-depth admin check for server actions and ROUTE HANDLERS. Route
 * handlers under `(admin)` are NOT wrapped by the `(admin)` layout gate, so each
 * one must call this itself. Returns the admin's user id, or null if the caller
 * is not an admin.
 */
export async function requireAdmin(): Promise<{ userId: string | null } | null> {
  const { roles, userId } = await getCurrentUser()
  if (!roles.includes('admin')) return null
  return { userId }
}
