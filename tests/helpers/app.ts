// Starts the built app (run `npm run build` first) against the fake backends.
import { spawn } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import net from "node:net";
import path from "node:path";
import { startFake, type Fake, type Rows } from "./fake";

export const PASSWORD = "test-passwort";
const root = path.resolve(__dirname, "../..");

const freePort = () => new Promise<number>((resolve) => {
  const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address() as { port: number }; s.close(() => resolve(port)); });
});

export async function startApp(sheets: Record<string, Rows>, env: Record<string, string> = {}): Promise<{ url: string; fake: Fake; stop: () => void; login: () => Promise<string>; log: () => string }> {
  const fake = await startFake(sheets);
  const port = await freePort();
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
  const child = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "start", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: root,
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "production",
      NODE_OPTIONS: `--require ${path.join(__dirname, "preload.cjs")}`, FAKE_PORT: String(fake.port),
      GOOGLE_SHEET_ID: "sheet", OPENAI_API_KEY: "k", PASSWORD,
      GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({ type: "service_account", client_email: "a@b.c", private_key: privateKey }),
      ...env,
    } as unknown as NodeJS.ProcessEnv,
  });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { out += d; });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    try { await fetch(url); break; } catch { if (i > 100) throw new Error(`App startet nicht:\n${out}`); await new Promise((r) => setTimeout(r, 100)); }
  }
  const login = async () => {
    const r = await fetch(`${url}/api/auth`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: PASSWORD }) });
    return r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  };
  return { url, fake, login, log: () => out, stop: () => { child.kill(); fake.close(); } };
}

export const baseSheets = (): Record<string, Rows> => ({
  Tabelle1: [["Datum", "Uhrzeit", "Name", "Kcal", "Eiweiß", "Fett", "KH", "Menge", "Einheit", "Einheitsgewicht"]],
  "Aktivitäten": [["Datum", "Aktivität", "Kcal", "Uhrzeit"]],
  Gewicht: [["Datum", "Gewicht", "Fett", "Muskel", "Wasser"], ["1.1.2026", "92.4", "20", "40", "55"]],
  Favoriten: [["Name", "Kcal", "Eiweiß", "Fett", "KH", "Einheit", "Gewicht"], ["skyr natur", 65, 11, 0.2, 4, "g"], ["ei", 137, 12, 9.3, 1.5, "Stück", 58]],
  Ziele: [["Kcal", "KH", "Eiweiß", "Fett", "Start", "Ziel", "TDEE"], [2200, 250, 130, 70, 95, 85, 2600]],
  Habits: [["Datum"]],
});
