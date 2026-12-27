let stream: MediaStream | null = null;
let lock: any = null;
let request = 0;

// Standardized 720p / 30fps rear camera profile across all mobile devices.
export const CAMERA_CONSTRAINTS: MediaStreamConstraints = {
  video: {
    facingMode: { ideal: "environment" },
    width: { ideal: 1280, max: 1280 },
    height: { ideal: 720, max: 720 },
    frameRate: { ideal: 30, max: 30 },
  },
  audio: false,
};

export async function startCamera(video: HTMLVideoElement): Promise<boolean> {
  stopCamera();
  const mine = request;
  try {
    const s = await navigator.mediaDevices.getUserMedia(CAMERA_CONSTRAINTS);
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
