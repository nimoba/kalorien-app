import type { NextApiRequest, NextApiResponse } from "next";
import { google } from "googleapis";
import { SchaetzungError, schaetzeText } from "../../lib/schaetzung";

// ✅ Favoriten-Tabelle checken
async function checkFavoritMatch(name: string) {
  const auth = new google.auth.GoogleAuth({
    credentials: JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON || ""),
    scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
  });

  const sheets = google.sheets({ version: "v4", auth });
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: process.env.GOOGLE_SHEET_ID,
    range: "Favoriten!A2:G", // Erweitert um Einheit und Einheitsgewicht
  });

  const zeilen = res.data.values || [];
  const nameClean = name.trim().toLowerCase();

  for (const z of zeilen) {
    if (z[0].trim().toLowerCase() === nameClean) {
      const unit = z[5] || 'g';
      const unitWeight = z[6] ? Number(z[6]) : undefined;
      
      return {
        Kalorien: z[1],
        Eiweiß: z[2],
        Fett: z[3],
        Kohlenhydrate: z[4],
        menge: unit === 'Stück' || unit === 'Portion' ? 1 : 100, // Default Menge basierend auf Einheit
        unit: unit,
        unitWeight: unitWeight,
        from: "favoriten",
      };
    }
  }

  return null;
}

// ✅ Haupt-Handler: Favorit oder KI-Schätzung – aber NICHT speichern
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const { text } = req.body;
  if (!text) return res.status(400).json({ error: "Kein Text erhalten" });

  // Favoriten zuerst prüfen
  const favorit = await checkFavoritMatch(text);
  if (favorit) {
    return res.status(200).json({ source: "favoriten", ...favorit });
  }

  try {
    const s = await schaetzeText(String(text).slice(0, 1000));
    return res.status(200).json({
      source: "gpt",
      Kalorien: s.pro100.kcal,
      Eiweiß: s.pro100.eiweiss,
      Fett: s.pro100.fett,
      Kohlenhydrate: s.pro100.kh,
      menge: s.menge,
      unit: s.unit,
      unitWeight: s.unitWeight,
      aufschluesselung: s.aufschluesselung,
    });
  } catch (err) {
    console.error("Fehler bei der KI-Schätzung:", err);
    const known = err instanceof SchaetzungError;
    return res.status(known ? err.status : 500).json({ error: known ? err.message : "Schätzung fehlgeschlagen" });
  }
}
