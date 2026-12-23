import { openaiChat } from "./openai";

/** Estimates burned kcal from a description and body weight. Returns null if the answer has no number. */
export async function schaetzeSportKcal(beschreibung: string, gewicht: number | string): Promise<number | null> {
  const prompt = `
Ich wiege ${gewicht} kg.
Ich habe folgendes gemacht: ${beschreibung}.

Schätze realistisch, wie viele Kalorien ich dadurch verbraucht habe.

❗ Antworte bitte **nur mit einer Zahl**, ohne Einheit oder Text.
`;
  const res = await openaiChat({
    temperature: 0.3,
    messages: [
      { role: "system", content: "Du bist ein Sportwissenschaftler und Experte für Kalorienverbrauchsschätzung." },
      { role: "user", content: prompt },
    ],
  });
  const json = await res.json();
  const raw: string = json.choices?.[0]?.message?.content?.trim() || "";
  const kcal = parseFloat(raw.replace(/[^\d.]/g, ""));
  return isNaN(kcal) ? null : kcal;
}
