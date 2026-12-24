import assert from "node:assert/strict";
import { test } from "node:test";
import { bewegung, koerperAus, pruefePose, richteAus, type Koerper, type Landmark } from "../lib/pose";
import { baseSheets, startApp } from "./helpers/app";

const W = 480, H = 640;
/** Standing person, positions relative to the picture. */
function person({ breite = 0.2, y0 = 0.1, hoehe = 0.8, x = 0.5 } = {}): Landmark[] {
  const lm: Landmark[] = Array.from({ length: 33 }, () => ({ x, y: y0, visibility: 0.9 }));
  const paar = (i: number, y: number, b: number) => { lm[i] = { x: x + b / 2, y: y0 + y * hoehe, visibility: 0.9 }; lm[i + 1] = { x: x - b / 2, y: y0 + y * hoehe, visibility: 0.9 }; };
  paar(11, 0.15, breite); paar(23, 0.48, breite / 2); paar(25, 0.72, breite / 2); paar(27, 0.98, breite / 2);
  return lm;
}

test("Pose: nur auslösen, wenn alles passt", () => {
  const p = (lm: Landmark[] | null, pose: "vorn" | "seite" | "hinten") => pruefePose(lm, W, H, pose);
  assert.equal(p(person(), "vorn"), null);
  assert.equal(p(person(), "hinten"), null);
  assert.match(p(person(), "seite")!, /Seite/);
  assert.equal(p(person({ breite: 0.04 }), "seite"), null);
  assert.match(p(person({ breite: 0.04 }), "hinten")!, /Rücken/);
  assert.match(p(null, "vorn")!, /ins Bild/);
  assert.match(p(person({ y0: 0.25 }), "vorn")!, /zurück/);
  assert.match(p(person({ y0: 0.3, hoehe: 0.35 }), "vorn")!, /näher/);
  assert.match(p(person({ x: 0.2 }), "vorn")!, /Mitte/);
  const a = koerperAus(person(), W, H);
  assert.equal(bewegung(a, a), 0);
  assert.ok(bewegung(a, koerperAus(person({ x: 0.55 }), W, H)) > 0.02);
});

test("Ausrichten: verschoben, skaliert und gedreht landet wieder übereinander", () => {
  const basis = koerperAus(person(), W, H);
  const versetzt = (k: number, r: number, dx: number, dy: number): Koerper => ({ w: W, h: H, punkte: basis.punkte.map((p) => p && { x: k * (p.x * Math.cos(r) - p.y * Math.sin(r)) + dx, y: k * (p.x * Math.sin(r) + p.y * Math.cos(r)) + dy }) });
  const ohneFuss: Koerper = { ...basis, punkte: basis.punkte.map((p, i) => (i === 3 ? null : p)) };
  const fotos = [versetzt(0.7, 0.05, 40, 90), versetzt(1.1, -0.04, -30, 10), ohneFuss, null, basis];
  const lagen = richteAus(fotos);
  assert.equal(lagen[3], null);
  const orte = fotos.map((f, i) => {
    const l = lagen[i];
    if (!f || !l) return null;
    return f.punkte.map((p) => {
      if (!p) return null;
      const x = p.x - f.w / 2, y = p.y - f.h / 2;
      return [l.cx + l.k * (x * Math.cos(l.winkel) - y * Math.sin(l.winkel)), l.cy + l.k * (x * Math.sin(l.winkel) + y * Math.cos(l.winkel))];
    });
  });
  const ziel = orte[4]!;
  assert.ok(Math.abs(ziel[0]![1] - 0.24) < 1e-9 && Math.abs(ziel[3]![1] - 0.88) < 1e-9 && Math.abs(ziel[0]![0]) < 1e-9);
  for (const i of [0, 1, 2]) orte[i]!.forEach((p, n) => p && assert.ok(Math.hypot(p[0] - ziel[n]![0], p[1] - ziel[n]![1]) < 1e-6));
  assert.deepEqual(richteAus([null, null]), [null, null]);
  // a wrong detection (body lying across the picture) is not used
  assert.equal(richteAus([versetzt(1, 1.5, 500, 0), basis])[0], null);
});

test("Fotos: Liste ohne Bilddaten, Bilder einzeln, Upload über 1 MB, nur mit Login", async () => {
  const app = await startApp(baseSheets());
  try {
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(50_000, 7)]);
    for (let i = 0; i < 130; i++) app.fake.drive.push({ id: `datei-nummer-${i}`, name: `01-01-2026_10-00_${i % 2 ? "vorn" : "seite"}.jpg`, createdTime: "2026-01-01T10:00:00Z", data: jpg });
    const cookie = `${await app.login()}; google_access_token=x; google_refresh_token=y; google_token_expiry=${Date.now() + 3_600_000}`;
    const get = (p: string, c = cookie) => fetch(app.url + p, { headers: { cookie: c } });
    const text = await (await get("/api/get-progress-photos")).text();
    const { photos } = JSON.parse(text);
    assert.equal(photos.length, 130);
    assert.ok(text.length < 50_000);
    assert.deepEqual(photos[1], { id: "datei-nummer-1", pose: "vorn", timestamp: "2026-01-01T10:00:00Z", name: "01-01-2026_10-00_vorn.jpg" });
    const img = await get("/api/progress-photo?id=datei-nummer-1");
    assert.deepEqual([img.status, img.headers.get("content-type"), (await img.arrayBuffer()).byteLength], [200, "image/jpeg", jpg.length]);
    assert.match(img.headers.get("cache-control")!, /^private/);
    assert.equal((await get("/api/progress-photo?id=datei-nummer-1", "")).status, 401);
    assert.equal((await get("/api/progress-photo?id=../../x")).status, 400);
    assert.equal((await get("/api/progress-photo?id=gibt-es-nicht-1")).status, 502);
    const gross = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(2_000_000, 9)]);
    const up = await fetch(`${app.url}/api/upload-progress-photo-oauth`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ photoData: `data:image/jpeg;base64,${gross.toString("base64")}`, pose: "vorn", timestamp: "2026-01-02T10:00:00Z" }) });
    assert.equal(up.status, 200);
    assert.equal(app.fake.drive.at(-1)!.data.length, gross.length);
  } finally { app.stop(); }
});
