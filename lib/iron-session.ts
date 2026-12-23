import { cookies } from "next/headers";
import { getIronSession } from "iron-session";
import { sessionOptions, type SessionData } from "./session";

/** Returns an iron-session bound to Next's request cookie store. */
export async function getSession() {
  return getIronSession<SessionData>(await cookies(), sessionOptions);
}
