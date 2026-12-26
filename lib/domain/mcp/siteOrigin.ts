import { appUrlFrom } from "../notifications/runtime.ts";

/** The app's public origin (https in hosted mode), the same value email links use. Throws when unset. */
export function resolveSiteOrigin(): string {
  const origin = appUrlFrom(process.env);
  if (!origin) throw new Error("NEXT_PUBLIC_APP_URL is not set.");
  return origin;
}
