import type { NextApiRequest, NextApiResponse } from "next";
import { SchaetzungError, schaetzeFoto } from "../../lib/schaetzung";

// The default limit of 1 MB rejected phone photos. Vercel itself allows 4.5 MB; the app sends ~0.3 MB.
export const config = { api: { bodyParser: { sizeLimit: "4mb" } } };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const image = req.body?.image;
  if (typeof image !== "string" || !/^[A-Za-z0-9+/]+=*$/.test(image)) {
    return res.status(400).json({ error: "Kein gültiges Bild erhalten" });
  }

  try {
    const s = await schaetzeFoto(image);
    // The app books photos in grams
    return res.status(200).json({ name: s.name, ...s.pro100, menge: s.gramm, aufschluesselung: s.aufschluesselung });
  } catch (err) {
    console.error("Fehler bei der Foto-Auswertung:", err);
    const known = err instanceof SchaetzungError;
    return res.status(known ? err.status : 500).json({ error: known ? err.message : "Foto konnte nicht analysiert werden" });
  }
}
