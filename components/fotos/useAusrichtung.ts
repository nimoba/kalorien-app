'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { koerperAus, richteAus, type Koerper, type Lage } from '../../lib/pose';
import { erkenne } from '../../utils/pose';

export interface Foto { id: string; pose: string; src: string; timestamp: Date }

const KEY = 'fotos_koerper_v1';
type Speicher = Record<string, Koerper | null>;
const lese = (): Speicher => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };

/** Finds the body in every photo once (kept on the phone) and returns how to move each photo so all bodies match. */
export function useAusrichtung(fotos: Foto[], aktiv: boolean): { lagen: Record<string, Lage | null>; offen: number } {
  const [koerper, setKoerper] = useState<Speicher>({});
  const gescheitert = useRef(new Set<string>());
  const [fehler, setFehler] = useState(false);

  useEffect(() => { setKoerper(lese()); }, []);

  useEffect(() => {
    if (!aktiv) return;
    let stop = false;
    (async () => {
      const bekannt = lese();
      for (const f of fotos) {
        if (f.id in bekannt || gescheitert.current.has(f.id)) continue;
        try {
          const img = new Image();
          img.src = f.src;
          await img.decode();
          if (stop) return;
          const lm = await erkenne(img);
          bekannt[f.id] = lm && koerperAus(lm, img.naturalWidth, img.naturalHeight);
          if (!f.id.startsWith('lokal-')) try { localStorage.setItem(KEY, JSON.stringify({ ...lese(), [f.id]: bekannt[f.id] })); } catch { /* storage full: detect again next time */ }
        } catch (err) {
          console.error('Ausrichten:', err);
          gescheitert.current.add(f.id);
          setFehler((v) => !v); // re-render, so the counter goes down
        }
        if (stop) return;
        setKoerper((k) => ({ ...k, ...bekannt }));
        await new Promise((r) => setTimeout(r, 0)); // keeps the page responsive
      }
    })();
    return () => { stop = true; };
  }, [fotos, aktiv]);

  return useMemo(() => {
    void fehler;
    const offen = fotos.filter((f) => !(f.id in koerper) && !gescheitert.current.has(f.id)).length;
    const lagen: Record<string, Lage | null> = {};
    if (!aktiv || offen) return { lagen, offen: aktiv ? offen : 0 }; // all at once, otherwise the photos would jump around
    for (const pose of new Set(fotos.map((f) => f.pose))) {
      const gruppe = fotos.filter((f) => f.pose === pose).sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
      richteAus(gruppe.map((f) => koerper[f.id] ?? null)).forEach((l, i) => { lagen[gruppe[i].id] = l; });
    }
    return { lagen, offen };
  }, [fotos, koerper, aktiv, fehler]);
}

