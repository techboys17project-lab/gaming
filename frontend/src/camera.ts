let stream: MediaStream | null = null;
let lock: any = null;
let request = 0;
export async function startCamera(video: HTMLVideoElement): Promise<boolean> {
  stopCamera();
  const mine = request;
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280, max: 1280 }, height: { ideal: 720, max: 720 } }, audio: false });
    if (mine !== request) { s.getTracks().forEach(t => t.stop()); return false; }
    stream = s; video.srcObject = s;
    await video.play();
    return true;
  } catch { return false; }
}
export function stopCamera() {
  request++;
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
}
export async function wake() {
  try { if (!document.hidden) lock = await (navigator as any).wakeLock?.request("screen"); } catch { /* unsupported or low battery */ }
}
export function unwake() { lock?.release().catch(() => {}); lock = null; }
