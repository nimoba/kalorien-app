import type { NextApiRequest, NextApiResponse } from "next";
import { schaetzeSportKcal } from "../../lib/sport";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const { beschreibung, gewicht } = req.body;
  if (!beschreibung || !gewicht) {
    return res.status(400).json({ error: "Beschreibung und Gewicht sind erforderlich." });
  }

  try {
    const kcal = await schaetzeSportKcal(beschreibung, gewicht);
    if (kcal === null) return res.status(500).json({ error: "Antwort konnte nicht interpretiert werden" });
    res.status(200).json({ kcal });
  } catch (err) {
    console.error("❌ Fehler bei GPT-Sport-Call:", err);
    res.status(500).json({ error: "Fehler bei GPT-Verarbeitung" });
  }
}
