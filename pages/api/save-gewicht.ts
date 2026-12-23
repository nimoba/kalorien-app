import type { NextApiRequest, NextApiResponse } from "next";
import { getSheets } from "../../lib/sheets";
import { todayDE, isoToDE, isValidISO } from "../../lib/date";
import { saveWeight } from "../../lib/speichern";

function parseDecimal(input: unknown): string {
  if (typeof input === "string") return input.replace(",", ".");
  return input?.toString() || "";
}

// Saves a weight entry. One row per day: a second entry on the same day replaces the first.
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const { gewicht, fett, muskel, wasser, datum } = req.body;

  if (!gewicht) return res.status(400).json({ error: "Gewicht ist erforderlich" });

  try {
    const result = await saveWeight(getSheets(), {
      day: isValidISO(datum) ? isoToDE(datum) : todayDE(),
      gewicht: parseDecimal(gewicht), fett: parseDecimal(fett), muskel: parseDecimal(muskel), wasser: parseDecimal(wasser),
    });
    res.status(200).json({ success: true, replaced: result === "ersetzt" });
  } catch (err) {
    console.error("Fehler beim Speichern des Gewichts:", err);
    res.status(500).json({ error: "Speichern fehlgeschlagen" });
  }
}
