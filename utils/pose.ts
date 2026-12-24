// Body detection in the browser. Model and WebAssembly come from our own domain, no picture leaves the phone for it.
// The version is pinned: newer releases of the package send usage logs to Google.
import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import type { Landmark } from '../lib/pose';

let landmarker: Promise<PoseLandmarker> | null = null;

export function ladePose(): Promise<PoseLandmarker> {
  landmarker ??= (async () => {
    const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
    const wasm = await FilesetResolver.forVisionTasks('/pose');
    return PoseLandmarker.createFromOptions(wasm, {
      baseOptions: { modelAssetPath: '/pose/pose_landmarker_lite.task', delegate: 'CPU' },
      runningMode: 'IMAGE',
      numPoses: 1,
    });
  })().catch((err) => { landmarker = null; throw err; });
  return landmarker;
}

export async function erkenne(bild: HTMLImageElement | HTMLVideoElement): Promise<Landmark[] | null> {
  return (await ladePose()).detect(bild).landmarks[0] ?? null;
}
