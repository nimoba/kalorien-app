// Geometry for the progress photos: is the person posing correctly, and how must a photo be moved to match the others?
export type PoseType = 'vorn' | 'seite' | 'hinten';
export interface Landmark { x: number; y: number; visibility?: number }
interface Punkt { x: number; y: number }

/** Middle of shoulders, hips, knees and ankles in pixels. Middles do not care if left and right are mixed up (back view). */
export interface Koerper { w: number; h: number; punkte: (Punkt | null)[] }

const PAARE = [[11, 12], [23, 24], [25, 26], [27, 28]];
const sichtbar = (l: Landmark) => (l.visibility ?? 1) > 0.5;

export function koerperAus(lm: Landmark[], w: number, h: number): Koerper {
  return {
    w, h,
    punkte: PAARE.map(([a, b]) => {
      const x = (lm[a].x + lm[b].x) / 2, y = (lm[a].y + lm[b].y) / 2;
      return (sichtbar(lm[a]) || sichtbar(lm[b])) && x > 0 && x < 1 && y > 0 && y < 1 ? { x: x * w, y: y * h } : null;
    }),
  };
}

/** Moves, scales and turns a photo. Unit is the height of the frame; (0, 0) is the middle of its top edge. */
export interface Lage { cx: number; cy: number; k: number; winkel: number }

// Where shoulders, hips, knees and ankles of the reference photo end up in the frame
const SCHULTER_Y = 0.24;
const UNTEN_Y = [0, 0.5, 0.7, 0.88];

function fit(von: Punkt[], nach: Punkt[]) {
  const mitte = (p: Punkt[]) => ({ x: p.reduce((s, q) => s + q.x, 0) / p.length, y: p.reduce((s, q) => s + q.y, 0) / p.length });
  const a = mitte(von), b = mitte(nach);
  let dot = 0, cross = 0, norm = 0;
  von.forEach((p, i) => {
    const ax = p.x - a.x, ay = p.y - a.y, bx = nach[i].x - b.x, by = nach[i].y - b.y;
    dot += ax * bx + ay * by; cross += ax * by - ay * bx; norm += ax * ax + ay * ay;
  });
  const k = Math.hypot(dot, cross) / norm, winkel = Math.atan2(cross, dot);
  const karte = (p: Punkt) => {
    const x = p.x - a.x, y = p.y - a.y;
    return { x: b.x + k * (x * Math.cos(winkel) - y * Math.sin(winkel)), y: b.y + k * (x * Math.sin(winkel) + y * Math.cos(winkel)) };
  };
  return { k, winkel, karte, fehler: Math.max(...von.map((p, i) => { const q = karte(p); return Math.hypot(q.x - nach[i].x, q.y - nach[i].y); })) };
}

/** Positions for photos of the same pose, newest last. null = could not be aligned, show as is. */
export function richteAus(fotos: (Koerper | null)[]): (Lage | null)[] {
  const anzahl = (k: Koerper | null) => (k?.punkte[0] ? k.punkte.filter(Boolean).length : 0);
  const best = Math.max(0, ...fotos.map(anzahl));
  if (best < 2) return fotos.map(() => null);
  const ref = [...fotos].reverse().find((k) => anzahl(k) === best)!;
  const schulter = ref.punkte[0]!;
  const unten = ref.punkte.reduce((n, p, i) => (p ? i : n), 0);
  const mx = ref.punkte.reduce((s, p) => s + (p?.x ?? 0), 0) / best;
  const s = (UNTEN_Y[unten] - SCHULTER_Y) / (ref.punkte[unten]!.y - schulter.y);
  if (!(s > 0)) return fotos.map(() => null);
  const ziel = ref.punkte.map((p) => p && { x: (p.x - mx) * s, y: SCHULTER_Y + (p.y - schulter.y) * s });

  return fotos.map((f) => {
    if (!f) return null;
    const idx = ziel.map((_, i) => i).filter((i) => ziel[i] && f.punkte[i]);
    if (idx.length < 2) return null;
    const { k, winkel, karte, fehler } = fit(idx.map((i) => f.punkte[i]!), idx.map((i) => ziel[i]!));
    // A strong turn or a poor fit means the body was not detected properly
    if (!(k > 0) || Math.abs(winkel) > 0.35 || fehler > 0.06) return null;
    const c = karte({ x: f.w / 2, y: f.h / 2 });
    return { cx: c.x, cy: c.y, k, winkel };
  });
}

/** What the person still has to do for this pose, or null if everything fits. */
export function pruefePose(lm: Landmark[] | null, w: number, h: number, pose: PoseType): string | null {
  if (!lm) return 'Stell dich ganz ins Bild';
  const k = koerperAus(lm, w, h);
  const [schulter, huefte, , fuss] = k.punkte;
  if (!schulter || !huefte) return 'Stell dich ganz ins Bild';
  if (!fuss || fuss.y > 0.97 * h || lm[0].y < 0.05) return 'Geh einen Schritt zurück';
  if (fuss.y - lm[0].y * h < 0.45 * h) return 'Komm etwas näher';
  if (Math.abs(huefte.x / w - 0.5) > 0.17) return 'Stell dich in die Mitte';
  const breite = (Math.abs(lm[11].x - lm[12].x) * w) / Math.hypot(schulter.x - huefte.x, schulter.y - huefte.y);
  // Measured on real photos: side view 0.03 to 0.37, front and back 0.55 to 0.72
  if (pose === 'seite') return breite < 0.4 ? null : 'Dreh dich zur Seite';
  if (breite > 0.5) return null;
  return pose === 'vorn' ? 'Dreh dich zur Kamera' : 'Dreh dich mit dem Rücken zur Kamera';
}

/** Largest movement of the body between two pictures, relative to the picture height. */
export function bewegung(a: Koerper, b: Koerper): number {
  return Math.max(...a.punkte.map((p, i) => { const q = b.punkte[i]; return p && q ? Math.hypot(p.x - q.x, p.y - q.y) / a.h : 0; }));
}
