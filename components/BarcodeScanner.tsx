'use client';
import { Html5Qrcode } from "html5-qrcode";
import { useEffect, useRef, useState } from "react";

interface Props {
  onDetected: (code: string) => void;
}

// One camera at a time: a new start waits until the previous scanner has released the camera
let queue: Promise<void> = Promise.resolve();
const enqueue = (job: () => Promise<void>) => { queue = queue.then(job).catch(() => {}); };

function errorText(err: unknown): string {
  const s = String(err);
  if (/NotAllowed|Permission/i.test(s)) return "Kein Zugriff auf die Kamera. Bitte in den Browser-Einstellungen für diese Seite erlauben.";
  if (/NotFound|DevicesNotFound/i.test(s)) return "Keine Kamera gefunden.";
  if (/NotReadable|TrackStart/i.test(s)) return "Die Kamera wird gerade von einer anderen App benutzt.";
  return "Die Kamera konnte nicht gestartet werden.";
}

/** Starts the rear camera right away, without the extra buttons of the html5-qrcode default UI. */
export default function BarcodeScanner({ onDetected }: Props) {
  const detected = useRef(onDetected);
  useEffect(() => { detected.current = onDetected; });

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const [status, setStatus] = useState<"starting" | "running" | "error">("starting");
  const [error, setError] = useState("");
  const [deviceId, setDeviceId] = useState<string | null>(null); // null = the phone's default rear camera
  const [attempt, setAttempt] = useState(0);
  const [cameras, setCameras] = useState<string[]>([]);
  const [torch, setTorch] = useState<boolean | null>(null); // null = not supported

  useEffect(() => {
    let active = true;
    let done = false;
    let scanner: Html5Qrcode | null = null;
    setStatus("starting");
    setTorch(null);

    enqueue(async () => {
      if (!active) return;
      const s = new Html5Qrcode("scanner", false);
      try {
        await s.start(
          deviceId ?? { facingMode: "environment" },
          { fps: 10, qrbox: { width: 280, height: 110 } },
          (code) => {
            if (done || !active) return;
            done = true;
            detected.current(code);
          },
          () => {},
        );
      } catch (err) {
        console.error("Scanner:", err);
        if (active) { setError(errorText(err)); setStatus("error"); }
        return;
      }
      scanner = s;
      if (!active) return; // the cleanup below is queued behind this job and stops the camera
      scannerRef.current = s;
      setStatus("running");
      try {
        const feature = s.getRunningTrackCameraCapabilities().torchFeature();
        if (feature.isSupported()) setTorch(!!feature.value());
      } catch { /* no torch */ }
      const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput" && d.deviceId);
      const rear = all.filter((d) => /back|rear|environment|rück/i.test(d.label));
      if (active) setCameras((rear.length ? rear : all).map((d) => d.deviceId));
    });

    return () => {
      active = false;
      scannerRef.current = null;
      enqueue(async () => {
        if (!scanner) return;
        await scanner.stop();
        scanner.clear();
      });
    };
  }, [deviceId, attempt]);

  const nextCamera = () => {
    const current = deviceId ?? scannerRef.current?.getRunningTrackSettings().deviceId;
    setDeviceId(cameras[(cameras.indexOf(current ?? "") + 1) % cameras.length]);
  };

  const toggleTorch = async () => {
    try {
      await scannerRef.current?.getRunningTrackCameraCapabilities().torchFeature().apply(!torch);
      setTorch(!torch);
    } catch { /* stays as it is */ }
  };

  return (
    <div>
      <div id="scanner" style={{ width: "100%" }} />
      {status === "starting" && <p className="small muted" style={{ textAlign: "center", padding: 16 }}>Kamera wird gestartet…</p>}
      {status === "error" && (
        <div style={{ textAlign: "center", padding: 16 }}>
          <p className="small" style={{ color: "var(--danger)", marginBottom: 10 }}>{error}</p>
          <button className="btn btn-secondary btn-sm" onClick={() => setAttempt((n) => n + 1)}>Erneut versuchen</button>
        </div>
      )}
      {status === "running" && (torch !== null || cameras.length > 1) && (
        <div className="row" style={{ gap: 8, marginTop: 8 }}>
          {torch !== null && <button className="btn btn-secondary btn-sm" style={{ flex: 1 }} onClick={toggleTorch}>{torch ? "Licht aus" : "Licht an"}</button>}
          {cameras.length > 1 && <button className="btn btn-secondary btn-sm" style={{ flex: 1 }} onClick={nextCamera}>Kamera wechseln</button>}
        </div>
      )}
    </div>
  );
}
