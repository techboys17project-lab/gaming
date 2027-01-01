export interface NormalizedBBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PersonDetectionResult {
  person_in_reticle: boolean;
  confidence: number;
  bbox: NormalizedBBox | null;
  source: "mediapipe" | "fallback";
}

const FRAME_W = 320;
const FRAME_H = 240;
const MIN_PERSON_SCORE = 0.35;
const RETICLE_X = 0.5;
const RETICLE_Y = 0.5;
const RETICLE_PAD = 0.04;

interface MpDetection {
  boundingBox?: { originX: number; originY: number; width: number; height: number };
  categories?: { categoryName?: string; score?: number }[];
}

interface MpObjectDetector {
  detect(image: HTMLCanvasElement): { detections?: MpDetection[] };
}

let offscreen: HTMLCanvasElement | null = null;
let offCtx: CanvasRenderingContext2D | null = null;
let mpDetector: MpObjectDetector | null = null;
let mpInitPromise: Promise<MpObjectDetector | null> | null = null;
let mpFailed = false;
let lastDetectAt = 0;
let lastResult: PersonDetectionResult | null = null;

function ensureCanvas(): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") return null;
  if (!offscreen) {
    offscreen = document.createElement("canvas");
    offscreen.width = FRAME_W;
    offscreen.height = FRAME_H;
    offCtx = offscreen.getContext("2d", { willReadFrequently: true });
  }
  return offCtx;
}

function initMediaPipe(): Promise<MpObjectDetector | null> {
  if (mpDetector) return Promise.resolve(mpDetector);
  if (mpFailed) return Promise.resolve(null);
  if (mpInitPromise) return mpInitPromise;

  mpInitPromise = (async () => {
    try {
      const visionUrl = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs";
      const mod: any = await import(/* @vite-ignore */ visionUrl);
      if (!mod?.FilesetResolver || !mod?.ObjectDetector) {
        mpFailed = true;
        return null;
      }
      const fileset = await mod.FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm"
      );
      const detector: MpObjectDetector = await mod.ObjectDetector.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite",
          delegate: "GPU",
        },
        scoreThreshold: MIN_PERSON_SCORE,
        maxResults: 6,
        runningMode: "IMAGE",
      });
      mpDetector = detector;
      return detector;
    } catch {
      mpFailed = true;
      return null;
    }
  })();

  return mpInitPromise;
}

/** Kick off background initialization on user gesture without blocking gameplay. */
export function warmupPersonDetector(): void {
  if (!mpDetector && !mpFailed && !mpInitPromise) {
    void initMediaPipe();
  }
}

function bboxOverlapsReticle(b: NormalizedBBox): boolean {
  const x1 = b.x - RETICLE_PAD;
  const y1 = b.y - RETICLE_PAD;
  const x2 = b.x + b.w + RETICLE_PAD;
  const y2 = b.y + b.h + RETICLE_PAD;
  return RETICLE_X >= x1 && RETICLE_X <= x2 && RETICLE_Y >= y1 && RETICLE_Y <= y2;
}

/**
 * Lightweight fallback body-box check on the downscaled 320x240 frame.
 * Used when MediaPipe Tasks Vision has not loaded yet or is blocked/offline.
 * Measures center-column edge/luminance contrast vs. outer background strips.
 */
function fallbackBodyCheck(ctx: CanvasRenderingContext2D): PersonDetectionResult {
  try {
    const img = ctx.getImageData(0, 0, FRAME_W, FRAME_H);
    const d = img.data;
    const lum = (x: number, y: number) => {
      const i = (y * FRAME_W + x) * 4;
      return d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
    };

    const cx1 = Math.floor(FRAME_W * 0.34);
    const cx2 = Math.floor(FRAME_W * 0.66);
    const cy1 = Math.floor(FRAME_H * 0.18);
    const cy2 = Math.floor(FRAME_H * 0.86);

    let centerSum = 0;
    let centerCount = 0;
    let edgeHits = 0;
    let minX = cx2, maxX = cx1, minY = cy2, maxY = cy1;

    for (let y = cy1; y < cy2; y += 4) {
      for (let x = cx1; x < cx2; x += 4) {
        const l = lum(x, y);
        centerSum += l;
        centerCount++;
        const gx = Math.abs(l - lum(Math.min(FRAME_W - 1, x + 4), y));
        const gy = Math.abs(l - lum(x, Math.min(FRAME_H - 1, y + 4)));
        if (gx + gy > 34) {
          edgeHits++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    let outerSum = 0;
    let outerCount = 0;
    for (let y = cy1; y < cy2; y += 8) {
      for (let x = 8; x < Math.floor(FRAME_W * 0.2); x += 8) {
        outerSum += lum(x, y);
        outerCount++;
      }
      for (let x = Math.floor(FRAME_W * 0.8); x < FRAME_W - 8; x += 8) {
        outerSum += lum(x, y);
        outerCount++;
      }
    }

    if (!centerCount || !outerCount) {
      return { person_in_reticle: false, confidence: 0, bbox: null, source: "fallback" };
    }

    const contrast = Math.abs(centerSum / centerCount - outerSum / outerCount);
    const edgeRatio = edgeHits / centerCount;
    const confidence = Math.min(1, Math.round((edgeRatio * 2.2 + contrast / 95) * 100) / 100);
    const hasBox = edgeHits >= 12 && maxX > minX && maxY > minY;
    const bbox: NormalizedBBox | null = hasBox
      ? {
          x: Math.round((minX / FRAME_W) * 1000) / 1000,
          y: Math.round((minY / FRAME_H) * 1000) / 1000,
          w: Math.round(((maxX - minX) / FRAME_W) * 1000) / 1000,
          h: Math.round(((maxY - minY) / FRAME_H) * 1000) / 1000,
        }
      : null;

    const hit = Boolean(bbox && confidence >= 0.42 && bboxOverlapsReticle(bbox));
    return {
      person_in_reticle: hit,
      confidence,
      bbox: hit ? bbox : bbox,
      source: "fallback",
    };
  } catch {
    return { person_in_reticle: false, confidence: 0, bbox: null, source: "fallback" };
  }
}

/**
 * Throttled / on-shot person check at the center reticle.
 * Draws the live camera frame onto a 320x240 canvas and runs MediaPipe ObjectDetector
 * when ready, otherwise falls back instantly to the lightweight contrast/edge body check.
 */
export function detectPersonInReticle(videoEl: HTMLVideoElement | null): PersonDetectionResult {
  const now = performance.now();
  if (lastResult && now - lastDetectAt < 110) {
    return lastResult;
  }
  if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
    return { person_in_reticle: false, confidence: 0, bbox: null, source: "fallback" };
  }

  const ctx = ensureCanvas();
  if (!ctx || !offscreen) {
    return { person_in_reticle: false, confidence: 0, bbox: null, source: "fallback" };
  }

  // Trigger background load once so subsequent shots can upgrade to MediaPipe.
  if (!mpDetector && !mpFailed && !mpInitPromise) {
    void initMediaPipe();
  }

  try {
    ctx.drawImage(videoEl, 0, 0, FRAME_W, FRAME_H);
  } catch {
    return { person_in_reticle: false, confidence: 0, bbox: null, source: "fallback" };
  }

  let result: PersonDetectionResult;
  if (mpDetector) {
    try {
      const det = mpDetector.detect(offscreen);
      const list = Array.isArray(det?.detections) ? det.detections : [];
      let bestHit: PersonDetectionResult | null = null;
      let bestAny: PersonDetectionResult | null = null;

      for (const item of list) {
        const cat = item.categories?.[0];
        const label = String(cat?.categoryName ?? "").toLowerCase();
        const score = typeof cat?.score === "number" ? cat.score : 0;
        if (label !== "person" || score < MIN_PERSON_SCORE || !item.boundingBox) continue;

        const bb = item.boundingBox;
        const norm: NormalizedBBox = {
          x: Math.max(0, Math.min(1, Math.round((bb.originX / FRAME_W) * 1000) / 1000)),
          y: Math.max(0, Math.min(1, Math.round((bb.originY / FRAME_H) * 1000) / 1000)),
          w: Math.max(0, Math.min(1, Math.round((bb.width / FRAME_W) * 1000) / 1000)),
          h: Math.max(0, Math.min(1, Math.round((bb.height / FRAME_H) * 1000) / 1000)),
        };
        const overlaps = bboxOverlapsReticle(norm);
        const candidate: PersonDetectionResult = {
          person_in_reticle: overlaps,
          confidence: Math.round(score * 100) / 100,
          bbox: norm,
          source: "mediapipe",
        };
        if (overlaps && (!bestHit || candidate.confidence > bestHit.confidence)) {
          bestHit = candidate;
        }
        if (!bestAny || candidate.confidence > bestAny.confidence) {
          bestAny = candidate;
        }
      }

      result = bestHit ?? bestAny ?? {
        person_in_reticle: false,
        confidence: 0,
        bbox: null,
        source: "mediapipe",
      };
    } catch {
      result = fallbackBodyCheck(ctx);
    }
  } else {
    result = fallbackBodyCheck(ctx);
  }

  lastDetectAt = now;
  lastResult = result;
  return result;
}
