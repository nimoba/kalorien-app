// The body detection runs in the browser from our own domain, so its WebAssembly has to be a public file.
import { cpSync } from "node:fs";
for (const f of ["vision_wasm_internal", "vision_wasm_nosimd_internal"]) {
  for (const ext of ["js", "wasm"]) cpSync(`node_modules/@mediapipe/tasks-vision/wasm/${f}.${ext}`, `public/pose/${f}.${ext}`);
}
