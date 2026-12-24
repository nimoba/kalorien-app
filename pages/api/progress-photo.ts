import type { NextApiRequest, NextApiResponse } from "next";
import { google } from "googleapis";
import { getAuthenticatedClient } from "../../utils/google-oauth";

// One photo per request. All photos in one answer would hit Vercel's limit of 4.5 MB.
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const { id } = req.query;
  if (typeof id !== "string" || !/^[\w-]{10,100}$/.test(id)) return res.status(400).json({ error: "Ungültige ID" });

  try {
    const auth = await getAuthenticatedClient(req, res);
    if (!auth) return res.status(401).json({ error: "Bitte neu bei Google anmelden", requiresAuth: true });
    const file = await google.drive({ version: "v3", auth }).files.get({ fileId: id, alt: "media" }, { responseType: "arraybuffer" });
    const type = String(file.headers["content-type"] || "");
    if (!/^image\/(jpeg|png|webp)/.test(type)) return res.status(415).json({ error: "Kein Bild" });
    res.setHeader("Content-Type", type);
    // Photos never change, so the phone may keep them. private: no shared cache on the way
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
    return res.status(200).send(Buffer.from(file.data as ArrayBuffer));
  } catch (error) {
    console.error("Foto konnte nicht geladen werden:", error);
    return res.status(502).json({ error: "Foto konnte nicht geladen werden" });
  }
}
