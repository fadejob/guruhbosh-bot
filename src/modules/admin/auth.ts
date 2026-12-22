/** Sign-in of the web panel: one password, then a signed cookie that never contains it. */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_SEC = 7 * 86_400;
const digest = (s: string) => createHash("sha256").update(s).digest();

export const passwordOk = (given: string, real: string | undefined) => !!real && timingSafeEqual(digest(given), digest(real));

const sign = (exp: number, password: string) => createHmac("sha256", digest(`panel:${password}`)).update(String(exp)).digest("base64url");

/** A new password ends every open session, because the signature depends on it. */
export function makeSession(password: string, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + SESSION_SEC;
  return `${exp}.${sign(exp, password)}`;
}

export function sessionOk(cookie: string | undefined, password: string | undefined, now = Date.now()): boolean {
  const [exp, sig] = (cookie ?? "").split(".");
  if (!password || !sig || !/^\d+$/.test(exp) || Number(exp) * 1000 < now) return false;
  return timingSafeEqual(digest(sig), digest(sign(Number(exp), password)));
}
