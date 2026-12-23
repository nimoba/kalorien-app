import type { NextApiRequest, NextApiResponse } from "next";
import { SESSION_COOKIE, SESSION_DAYS, UI_COOKIE, createSession, safeEqual } from "../../lib/session";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const correct = process.env.PASSWORD;
  if (!correct) {
    console.error("PASSWORD ist nicht gesetzt, Login nicht möglich");
    return res.status(503).json({ success: false, error: "Login ist nicht konfiguriert" });
  }

  const password = req.body?.password;
  if (typeof password !== "string" || !safeEqual(password, correct)) {
    await new Promise((r) => setTimeout(r, 1000)); // slows down guessing
    return res.status(401).json({ success: false });
  }

  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  const attrs = `Path=/; Max-Age=${SESSION_DAYS * 86400}; SameSite=Lax${secure}`;
  res.setHeader("Set-Cookie", [
    `${SESSION_COOKIE}=${await createSession(correct)}; HttpOnly; ${attrs}`,
    `${UI_COOKIE}=1; ${attrs}`,
  ]);
  res.status(200).json({ success: true });
}
