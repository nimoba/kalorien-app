// Signed login session. Runs in middleware (edge) and in API routes, so it only uses Web Crypto.

export const SESSION_COOKIE = "app_session";
/** Readable by the client, only decides whether the login form is shown. It grants no access. */
export const UI_COOKIE = "app_logged_in";
export const SESSION_DAYS = 30;

const enc = new TextEncoder();

async function sign(payload: string, password: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(`kalorien-app-session:${password}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(payload)));
  return Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ (y[i % (y.length || 1)] ?? 0);
  return diff === 0;
}

/** Token format: "<expiry ms>.<hmac>". Changing PASSWORD invalidates every session. */
export async function createSession(password: string, now = Date.now()): Promise<string> {
  const exp = String(now + SESSION_DAYS * 86_400_000);
  return `${exp}.${await sign(exp, password)}`;
}

export async function isValidSession(token: string | undefined, password: string | undefined, now = Date.now()): Promise<boolean> {
  if (!token || !password) return false;
  const [exp, mac, ...rest] = token.split(".");
  if (rest.length || !mac || !/^\d{13}$/.test(exp) || Number(exp) <= now) return false;
  return safeEqual(mac, await sign(exp, password));
}
