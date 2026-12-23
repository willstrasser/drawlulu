import type { SessionData } from "./session";
import { getSession } from "./iron-session";

/**
 * Read the iron-session cookie and return the session user, or null if
 * the request has no valid session.
 */
export async function getUser(): Promise<SessionData | null> {
  const session = await getSession();
  // iron-session 9 types every field as optional until a session is saved.
  if (!session.userId || !session.username) return null;
  return {
    userId: session.userId,
    username: session.username,
    ...(session.imageUrl !== undefined && { imageUrl: session.imageUrl }),
  };
}
