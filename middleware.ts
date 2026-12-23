import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, UI_COOKIE, isValidSession } from "./lib/session";

// Every API route needs a login, except the login itself and the public widget routes.
export const config = { matcher: "/api/:path*" };

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (path === "/api/auth" || path.startsWith("/api/widget/")) return NextResponse.next();
  if (await isValidSession(req.cookies.get(SESSION_COOKIE)?.value, process.env.PASSWORD)) return NextResponse.next();

  const res = NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  // Makes the app show its login form on the next load
  res.cookies.set(UI_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
