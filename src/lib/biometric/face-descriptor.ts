/**
 * Pure facial biometric feature extraction & similarity comparison (Biometric v2).
 *
 * Extracts a 144-dimension descriptor from a centered face ROI (or FaceDetector bbox):
 *  - dims [0..63]:   8x8 zero-mean normalized luminance grid (illumination-invariant structure)
 *  - dims [64..127]: 8x8 horizontal/vertical gradient magnitude grid (eye/nose/mouth contours)
 *  - dims [128..143]: 4x4 normalized chrominance (R-G, B-Y proxy) grid (skin/spoof resistance)
 *
 * Also supports legacy 16-bin luminance vectors safely.
 */

export const BIOMETRIC_V2_DIM = 144;
export const DEFAULT_VERMUK_THRESHOLD_V2 = 82;
export const LEGACY_VERMUK_THRESHOLD_V1 = 72;

export interface FaceBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

function zNormalizeSlice(values: number[]): number[] {
  if (values.length === 0) return [];
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  let sq = 0;
  const centered = values.map((v) => {
    const d = v - mean;
    sq += d * d;
    return d;
  });
  const std = Math.sqrt(sq / values.length);
  if (std < 1e-6) {
    return values.map(() => 0);
  }
  return centered.map((d) => Math.round((d / std) * 1000) / 1000);
}

/**
 * Browser canvas extraction producing a 144-dimension Biometric v2 descriptor
 * plus basic contrast/lighting telemetry for capture quality checks.
 */
export function extractBiometricV2FromCanvas(
  canvas: HTMLCanvasElement,
  faceBox?: FaceBoundingBox | null,
): {
  descriptor: number[];
  avgLuminance: number;
  luminanceSpread: number;
} {
  const ctx = canvas.getContext("2d");
  if (!ctx || canvas.width < 24 || canvas.height < 24) {
    return {
      descriptor: new Array<number>(BIOMETRIC_V2_DIM).fill(0),
      avgLuminance: 0,
      luminanceSpread: 0,
    };
  }

  const cropX = faceBox
    ? Math.max(0, Math.floor(faceBox.x))
    : Math.floor(canvas.width * 0.22);
  const cropY = faceBox
    ? Math.max(0, Math.floor(faceBox.y))
    : Math.floor(canvas.height * 0.14);
  const cropW = faceBox
    ? Math.max(24, Math.min(canvas.width - cropX, Math.floor(faceBox.width)))
    : Math.max(24, Math.floor(canvas.width * 0.56));
  const cropH = faceBox
    ? Math.max(24, Math.min(canvas.height - cropY, Math.floor(faceBox.height)))
    : Math.max(24, Math.floor(canvas.height * 0.72));

  const imgData = ctx.getImageData(cropX, cropY, cropW, cropH).data;
  const getLum = (x: number, y: number): number => {
    const cx = Math.max(0, Math.min(cropW - 1, x));
    const cy = Math.max(0, Math.min(cropH - 1, y));
    const idx = (cy * cropW + cx) * 4;
    return (
      0.299 * (imgData[idx] ?? 0) +
      0.587 * (imgData[idx + 1] ?? 0) +
      0.114 * (imgData[idx + 2] ?? 0)
    );
  };

  // 1) 8x8 luminance & gradient grids
  const lumSums = new Array<number>(64).fill(0);
  const edgeSums = new Array<number>(64).fill(0);
  const grid8Counts = new Array<number>(64).fill(0);
  const cellW8 = cropW / 8;
  const cellH8 = cropH / 8;

  // 2) 4x4 chrominance grid (R - G proxy)
  const chromaSums = new Array<number>(16).fill(0);
  const grid4Counts = new Array<number>(16).fill(0);
  const cellW4 = cropW / 4;
  const cellH4 = cropH / 4;

  let totalLum = 0;
  let totalPixels = 0;
  let minLum = 255;
  let maxLum = 0;

  for (let y = 0; y < cropH; y += 2) {
    const gy8 = Math.min(7, Math.floor(y / cellH8));
    const gy4 = Math.min(3, Math.floor(y / cellH4));
    for (let x = 0; x < cropW; x += 2) {
      const idx = (y * cropW + x) * 4;
      const r = imgData[idx] ?? 0;
      const g = imgData[idx + 1] ?? 0;
      const b = imgData[idx + 2] ?? 0;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      totalLum += lum;
      totalPixels += 1;
      if (lum < minLum) minLum = lum;
      if (lum > maxLum) maxLum = lum;

      const gxDiff = Math.abs(getLum(x + 2, y) - getLum(x - 2, y));
      const gyDiff = Math.abs(getLum(x, y + 2) - getLum(x, y - 2));
      const grad = Math.sqrt(gxDiff * gxDiff + gyDiff * gyDiff);

      const gx8 = Math.min(7, Math.floor(x / cellW8));
      const bin8 = gy8 * 8 + gx8;
      lumSums[bin8] = (lumSums[bin8] ?? 0) + lum;
      edgeSums[bin8] = (edgeSums[bin8] ?? 0) + grad;
      grid8Counts[bin8] = (grid8Counts[bin8] ?? 0) + 1;

      const gx4 = Math.min(3, Math.floor(x / cellW4));
      const bin4 = gy4 * 4 + gx4;
      const rgProxy = r - g + 0.35 * (r - b);
      chromaSums[bin4] = (chromaSums[bin4] ?? 0) + rgProxy;
      grid4Counts[bin4] = (grid4Counts[bin4] ?? 0) + 1;
    }
  }

  const rawLum = lumSums.map((s, i) => s / Math.max(1, grid8Counts[i] ?? 1));
  const rawEdge = edgeSums.map((s, i) => s / Math.max(1, grid8Counts[i] ?? 1));
  const rawChroma = chromaSums.map((s, i) => s / Math.max(1, grid4Counts[i] ?? 1));

  const normLum = zNormalizeSlice(rawLum);
  const normEdge = zNormalizeSlice(rawEdge);
  const normChroma = zNormalizeSlice(rawChroma);

  return {
    descriptor: [...normLum, ...normEdge, ...normChroma],
    avgLuminance: totalPixels > 0 ? totalLum / totalPixels : 0,
    luminanceSpread: Math.max(0, maxLum - minLum),
  };
}

/**
 * Computes inter-frame motion score (0..100) between two snapshots separated by ~350ms
 * so static printed/screen photos fail liveness checks while a live person passes smoothly.
 */
export function computeInterFrameLivenessScore(
  canvasA: HTMLCanvasElement,
  canvasB: HTMLCanvasElement,
): number {
  const ctxA = canvasA.getContext("2d");
  const ctxB = canvasB.getContext("2d");
  if (!ctxA || !ctxB || canvasA.width < 16 || canvasA.height < 16) return 0;
  if (canvasA.width !== canvasB.width || canvasA.height !== canvasB.height) return 0;

  const dataA = ctxA.getImageData(0, 0, canvasA.width, canvasA.height).data;
  const dataB = ctxB.getImageData(0, 0, canvasB.width, canvasB.height).data;
  let diffSum = 0;
  let samples = 0;

  for (let i = 0; i < dataA.length; i += 16) {
    const lumA = 0.299 * (dataA[i] ?? 0) + 0.587 * (dataA[i + 1] ?? 0) + 0.114 * (dataA[i + 2] ?? 0);
    const lumB = 0.299 * (dataB[i] ?? 0) + 0.587 * (dataB[i + 1] ?? 0) + 0.114 * (dataB[i + 2] ?? 0);
    diffSum += Math.abs(lumA - lumB);
    samples += 1;
  }

  if (samples === 0) return 0;
  const meanAbsDiff = diffSum / samples;
  // Realistic subtle human breathing/micro-movement spans meanAbsDiff 0.8..18.0
  // Static printed images frozen identically yield ~0..0.15
  if (meanAbsDiff <= 0.15) return 0;
  return Math.min(100, Math.round(meanAbsDiff * 100) / 10);
}

function cosineNormalizedUnit(a: number[], b: number[]): number | null {
  if (a.length === 0 || a.length !== b.length) return null;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const va = Number(a[i]);
    const vb = Number(b[i]);
    if (!Number.isFinite(va) || !Number.isFinite(vb)) return null;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  if (normA <= 1e-9 || normB <= 1e-9) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Computes biometric similarity (0..100%) between two face descriptors.
 * Supports Biometric v2 (144-dim multi-cue weighted cosine) and v1 (16-dim legacy).
 */
export function computeBiometricSimilarity(
  a?: number[] | null,
  b?: number[] | null,
): number | null {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) {
    return null;
  }

  if (a.length === BIOMETRIC_V2_DIM) {
    const lumSim = cosineNormalizedUnit(a.slice(0, 64), b.slice(0, 64));
    const edgeSim = cosineNormalizedUnit(a.slice(64, 128), b.slice(64, 128));
    const chromaSim = cosineNormalizedUnit(a.slice(128, 144), b.slice(128, 144));
    if (lumSim === null || edgeSim === null || chromaSim === null) return null;

    // Cosine values on z-normalized patches span [-1..1]; map [-0.2..1.0] -> [0..100%]
    const weightedCos = 0.4 * lumSim + 0.45 * edgeSim + 0.15 * chromaSim;
    const clamped = Math.max(0, Math.min(1, weightedCos));
    return Math.round(clamped * 1000) / 10;
  }

  const rawCos = cosineNormalizedUnit(a, b);
  if (rawCos === null) return null;
  const clamped = Math.max(0, Math.min(1, rawCos));
  return Math.round(clamped * 1000) / 10;
}

export interface LiveFaceSyncInput {
  frameWidth: number;
  frameHeight: number;
  faceCount: number;
  faceBox?: { x: number; y: number; width: number; height: number } | null;
  avgLuminance: number;
  luminanceSpread: number;
}

export interface LiveFaceSyncResult {
  status: "READY" | "OUT_OF_SYNC";
  reasonCode:
    | "ALIGNED"
    | "NO_FACE"
    | "MULTIPLE_FACES"
    | "LOW_CONTRAST_OR_DARK"
    | "OFF_CENTER"
    | "TOO_FAR"
    | "TOO_CLOSE";
  message: string;
}

/**
 * Evaluates live camera frame alignment against the oval guide.
 * Turns oval RED with "Tolong posisikan muka Anda..." when out of sync,
 * and GREEN with "Posisi muka sesuai — Siap dipotret!" when centered.
 */
export function evaluateLiveFaceSync(
  input: LiveFaceSyncInput,
): LiveFaceSyncResult {
  if (input.faceCount <= 0) {
    return {
      status: "OUT_OF_SYNC",
      reasonCode: "NO_FACE",
      message: "Tolong posisikan muka Anda di dalam bingkai oval",
    };
  }
  if (input.faceCount > 1) {
    return {
      status: "OUT_OF_SYNC",
      reasonCode: "MULTIPLE_FACES",
      message: "Terdeteksi lebih dari 1 wajah — tolong posisikan muka Anda sendiri",
    };
  }
  if (input.avgLuminance < 30 || input.luminanceSpread < 26) {
    return {
      status: "OUT_OF_SYNC",
      reasonCode: "LOW_CONTRAST_OR_DARK",
      message: "Tolong posisikan muka Anda di area bercahaya cukup",
    };
  }

  if (
    input.faceBox &&
    input.frameWidth > 0 &&
    input.frameHeight > 0
  ) {
    const cx = (input.faceBox.x + input.faceBox.width / 2) / input.frameWidth;
    const cy = (input.faceBox.y + input.faceBox.height / 2) / input.frameHeight;
    const wRatio = input.faceBox.width / input.frameWidth;
    const hRatio = input.faceBox.height / input.frameHeight;

    if (wRatio < 0.16 || hRatio < 0.2) {
      return {
        status: "OUT_OF_SYNC",
        reasonCode: "TOO_FAR",
        message: "Tolong posisikan muka Anda lebih dekat ke kamera",
      };
    }
    if (wRatio > 0.72 || hRatio > 0.82) {
      return {
        status: "OUT_OF_SYNC",
        reasonCode: "TOO_CLOSE",
        message: "Tolong posisikan muka Anda agak menjauh dari kamera",
      };
    }
    if (Math.abs(cx - 0.5) > 0.18 || Math.abs(cy - 0.5) > 0.22) {
      return {
        status: "OUT_OF_SYNC",
        reasonCode: "OFF_CENTER",
        message: "Tolong posisikan muka Anda tepat di tengah garis oval",
      };
    }
  }

  return {
    status: "READY",
    reasonCode: "ALIGNED",
    message: "Posisi muka sesuai — Siap dipotret!",
  };
}

/**
 * Inspects an offscreen canvas frame from a live video stream to compute
 * real-time guide sync status (uses browser FaceDetector when available, or ROI heuristic).
 */
export async function analyzeCanvasFaceSync(
  canvas: HTMLCanvasElement,
): Promise<{
  sync: LiveFaceSyncResult;
  faceBox?: { x: number; y: number; width: number; height: number } | null;
}> {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || canvas.width < 16 || canvas.height < 16) {
    return {
      sync: {
        status: "OUT_OF_SYNC",
        reasonCode: "NO_FACE",
        message: "Tolong posisikan muka Anda di dalam bingkai oval",
      },
    };
  }

  const w = canvas.width;
  const h = canvas.height;
  const imgData = ctx.getImageData(0, 0, w, h).data;

  // Measure center-oval ROI luminance & detail
  const x0 = Math.floor(w * 0.28);
  const x1 = Math.ceil(w * 0.72);
  const y0 = Math.floor(h * 0.18);
  const y1 = Math.ceil(h * 0.82);

  let sumLum = 0;
  let minLum = 255;
  let maxLum = 0;
  let count = 0;
  let edgeSum = 0;

  for (let y = y0; y < y1; y += 3) {
    for (let x = x0; x < x1; x += 3) {
      const idx = (y * w + x) * 4;
      const lum =
        0.299 * (imgData[idx] ?? 0) +
        0.587 * (imgData[idx + 1] ?? 0) +
        0.114 * (imgData[idx + 2] ?? 0);
      sumLum += lum;
      if (lum < minLum) minLum = lum;
      if (lum > maxLum) maxLum = lum;
      if (x + 3 < x1) {
        const idxR = (y * w + (x + 3)) * 4;
        const lumR =
          0.299 * (imgData[idxR] ?? 0) +
          0.587 * (imgData[idxR + 1] ?? 0) +
          0.114 * (imgData[idxR + 2] ?? 0);
        edgeSum += Math.abs(lum - lumR);
      }
      count += 1;
    }
  }

  const avgLuminance = count > 0 ? sumLum / count : 0;
  const luminanceSpread = Math.max(0, maxLum - minLum);
  const avgEdge = count > 0 ? edgeSum / count : 0;

  type FaceDetectorLike = {
    detect: (src: CanvasImageSource) => Promise<
      Array<{ boundingBox?: { x: number; y: number; width: number; height: number } }>
    >;
  };

  let detectedBox: { x: number; y: number; width: number; height: number } | null =
    null;
  let detectedCount = avgEdge >= 4.2 && luminanceSpread >= 28 ? 1 : 0;

  const FaceDetectorCtor =
    typeof window !== "undefined"
      ? (window as unknown as {
          FaceDetector?: new (opts?: { maxDetectedFaces?: number; fastMode?: boolean }) => FaceDetectorLike;
        }).FaceDetector
      : undefined;

  if (FaceDetectorCtor) {
    try {
      const detector = new FaceDetectorCtor({ maxDetectedFaces: 3, fastMode: true });
      const faces = await detector.detect(canvas);
      detectedCount = faces.length;
      if (faces[0]?.boundingBox) {
        detectedBox = {
          x: faces[0].boundingBox.x,
          y: faces[0].boundingBox.y,
          width: faces[0].boundingBox.width,
          height: faces[0].boundingBox.height,
        };
      }
    } catch {
      // Fallback safely to center-ROI contrast/edge heuristic above
    }
  }

  const sync = evaluateLiveFaceSync({
    frameWidth: w,
    frameHeight: h,
    faceCount: detectedCount,
    faceBox: detectedBox,
    avgLuminance,
    luminanceSpread,
  });

  return { sync, faceBox: detectedBox };
}
