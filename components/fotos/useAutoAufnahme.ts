'use client';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { bewegung, koerperAus, pruefePose, type Koerper, type PoseType } from '../../lib/pose';
import { erkenne, ladePose } from '../../utils/pose';

const ABLAUF: { pose: PoseType; ansage: string }[] = [
  { pose: 'vorn', ansage: 'Stell dich mit dem Gesicht zur Kamera.' },
  { pose: 'seite', ansage: 'Dreh dich zur Seite.' },
  { pose: 'hinten', ansage: 'Dreh dich mit dem Rücken zur Kamera.' },
];
const RUHIG_MS = 1200;       // stand still this long before the photo is taken
const RUHIG_MAX = 0.02;      // movement that still counts as still
const ANSAGE_ALLE_MS = 6000; // repeat a spoken hint at most this often
const ABBRUCH_MS = 120_000;  // give up on a pose after this time

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function sprich(text: string) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'de-DE';
  speechSynthesis.speak(u);
}

function piep(audio: AudioContext | null) {
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain();
  o.frequency.value = 1100;
  g.gain.value = 0.25;
  o.connect(g).connect(audio.destination);
  o.start();
  o.stop(audio.currentTime + 0.18);
}

interface Optionen {
  video: RefObject<HTMLVideoElement | null>;
  setPose: (p: PoseType) => void;
  /** Takes the photo at once; the promise is the upload. */
  aufnehmen: (p: PoseType) => Promise<boolean>;
  fertig: (gespeichert: number, gesamt: number) => void;
  fehler: (text: string) => void;
}

/** Takes all three photos in one go: says what to do and releases when the pose fits and the person stands still. */
export function useAutoAufnahme(opt: Optionen) {
  const [hinweis, setHinweis] = useState<string | null>(null); // null = not running
  const o = useRef(opt);
  useEffect(() => { o.current = opt; });
  const lauf = useRef(0);

  const stop = useCallback(() => {
    lauf.current++;
    setHinweis(null);
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }, []);
  useEffect(() => stop, [stop]);

  const start = useCallback(async () => {
    const id = ++lauf.current;
    const aktiv = () => lauf.current === id;
    // Must happen inside the tap, otherwise the browser blocks sound
    let audio: AudioContext | null = null;
    try { audio = new AudioContext(); } catch { /* no sound */ }
    sprich('Es geht los.');
    setHinweis('Körpererkennung wird geladen…');
    let wach: { release: () => Promise<void> } | null = null;
    const uploads: Promise<boolean>[] = [];
    try {
      wach = await navigator.wakeLock?.request('screen').catch(() => null) ?? null;
      try { await ladePose(); } catch { throw new Error('Körpererkennung konnte nicht geladen werden'); }

      for (const { pose, ansage } of ABLAUF) {
        if (!aktiv()) return;
        o.current.setPose(pose);
        setHinweis(ansage);
        sprich(ansage);
        const beginn = Date.now();
        let gesagt = Date.now(), ruhigSeit = 0, anker: Koerper | null = null;

        for (;;) {
          await pause(120);
          if (!aktiv()) return;
          const v = o.current.video.current;
          if (!v?.videoWidth) continue;
          const lm = await erkenne(v);
          if (!aktiv()) return;
          const problem = pruefePose(lm, v.videoWidth, v.videoHeight, pose);
          if (problem) {
            anker = null;
            setHinweis(problem);
            if (Date.now() - gesagt > ANSAGE_ALLE_MS) { sprich(problem); gesagt = Date.now(); }
            if (Date.now() - beginn > ABBRUCH_MS) throw new Error('Pose nicht erkannt. Mehr Licht oder ein ruhiger Hintergrund kann helfen.');
            continue;
          }
          const jetzt = koerperAus(lm!, v.videoWidth, v.videoHeight);
          if (!anker || bewegung(anker, jetzt) > RUHIG_MAX) { anker = jetzt; ruhigSeit = Date.now(); }
          setHinweis('Stillhalten');
          if (Date.now() - ruhigSeit >= RUHIG_MS) break;
        }
        uploads.push(o.current.aufnehmen(pose));
        piep(audio);
        await pause(500);
      }
      if (!aktiv()) return;
      sprich('Fertig.');
      setHinweis('Fotos werden gespeichert…');
      const ok = await Promise.all(uploads);
      if (aktiv()) o.current.fertig(ok.filter(Boolean).length, ok.length);
    } catch (err) {
      if (aktiv()) o.current.fehler(err instanceof Error ? err.message : 'Automatische Aufnahme fehlgeschlagen');
    } finally {
      wach?.release().catch(() => {});
      setTimeout(() => audio?.close().catch(() => {}), 500);
      if (aktiv()) setHinweis(null);
    }
  }, []);

  return { hinweis, start, stop };
}
