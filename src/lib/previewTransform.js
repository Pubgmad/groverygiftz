/**
 * Shared deterministic transform model for Preview Editor + final JPEG bake.
 * Pan is stored as fractions of the editor frame (nx, ny) so mobile/desktop match.
 */

export function clampNumber(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/** Convert editor screen-pixel pan → frame-normalized pan. */
export function normalizePan(x = 0, y = 0, frameWidth = 0, frameHeight = 0) {
  const fw = Number(frameWidth) || 0;
  const fh = Number(frameHeight) || 0;
  return {
    nx: fw > 0 ? Number(x || 0) / fw : 0,
    ny: fh > 0 ? Number(y || 0) / fh : 0,
  };
}

/** Convert frame-normalized pan → screen pixels for the current editor frame. */
export function denormalizePan(nx = 0, ny = 0, frameWidth = 0, frameHeight = 0) {
  return {
    x: Number(nx || 0) * (Number(frameWidth) || 0),
    y: Number(ny || 0) * (Number(frameHeight) || 0),
  };
}

/**
 * Resolve normalized pan from a saved adjustments object.
 * Prefers nx/ny; falls back to x/y ÷ panBasis* (legacy screen pixels).
 */
export function resolveNormalizedPan(adjustments = {}, fallbackBasisWidth = 720, fallbackBasisHeight = 720) {
  if (Number.isFinite(Number(adjustments.nx)) || Number.isFinite(Number(adjustments.ny))) {
    return {
      nx: Number(adjustments.nx) || 0,
      ny: Number(adjustments.ny) || 0,
    };
  }
  const basisW = Number(adjustments.panBasisWidth) > 0
    ? Number(adjustments.panBasisWidth)
    : fallbackBasisWidth;
  const basisH = Number(adjustments.panBasisHeight) > 0
    ? Number(adjustments.panBasisHeight)
    : fallbackBasisHeight;
  return normalizePan(adjustments.x, adjustments.y, basisW, basisH);
}

/**
 * Commit-time adjustments: keep interactive x/y, add normalized nx/ny + basis.
 */
export function commitAdjustmentsWithFrame(adjustments = {}, frameWidth = 0, frameHeight = 0) {
  const fw = Math.max(0, Number(frameWidth) || 0);
  const fh = Math.max(0, Number(frameHeight) || 0);
  const { nx, ny } = (Number.isFinite(Number(adjustments.nx)) || Number.isFinite(Number(adjustments.ny)))
    ? { nx: Number(adjustments.nx) || 0, ny: Number(adjustments.ny) || 0 }
    : normalizePan(adjustments.x, adjustments.y, fw, fh);
  const pixels = denormalizePan(nx, ny, fw, fh);
  return {
    ...adjustments,
    zoom: Math.max(0.1, Number(adjustments.zoom) || 1),
    rotation: Number(adjustments.rotation) || 0,
    orientation: adjustments.orientation || 'auto',
    fitMode: adjustments.fitMode || 'fit',
    x: pixels.x,
    y: pixels.y,
    nx,
    ny,
    panBasisWidth: fw || Number(adjustments.panBasisWidth) || 0,
    panBasisHeight: fh || Number(adjustments.panBasisHeight) || 0,
  };
}

function containedRect(sourceWidth, sourceHeight, boxWidth, boxHeight) {
  const scale = Math.min(
    boxWidth / Math.max(1, sourceWidth),
    boxHeight / Math.max(1, sourceHeight)
  );
  const width = sourceWidth * scale;
  const height = sourceHeight * scale;
  return {
    x: (boxWidth - width) / 2,
    y: (boxHeight - height) / 2,
    width,
    height,
    scale,
  };
}

/**
 * Draw params shared by canvas bake (and tests).
 * Matches editor semantics: contain rotated bounds in frame, then zoom about center, then pan as frame fractions.
 */
export function getPreviewDrawParams({
  imageWidth,
  imageHeight,
  canvasWidth,
  canvasHeight,
  zoom = 1,
  rotation = 0,
  nx = 0,
  ny = 0,
}) {
  const srcW = Math.max(1, Number(imageWidth) || 1);
  const srcH = Math.max(1, Number(imageHeight) || 1);
  const canvasW = Math.max(1, Number(canvasWidth) || 1);
  const canvasH = Math.max(1, Number(canvasHeight) || 1);
  const rot = ((Number(rotation || 0) % 360) + 360) % 360;
  const rad = (rot * Math.PI) / 180;
  const boundW = Math.abs(Math.cos(rad)) * srcW + Math.abs(Math.sin(rad)) * srcH;
  const boundH = Math.abs(Math.sin(rad)) * srcW + Math.abs(Math.cos(rad)) * srcH;
  const fitted = containedRect(boundW, boundH, canvasW, canvasH);
  const z = Math.max(0.1, Number(zoom) || 1);
  const scaleToBound = (fitted.width * z) / Math.max(1, boundW);
  const drawW = srcW * scaleToBound;
  const drawH = srcH * scaleToBound;
  const centerX = canvasW / 2 + Number(nx || 0) * canvasW;
  const centerY = canvasH / 2 + Number(ny || 0) * canvasH;
  return {
    rotationDeg: rot,
    rotationRad: rad,
    boundW,
    boundH,
    fitted,
    zoom: z,
    drawW,
    drawH,
    centerX,
    centerY,
  };
}

/** Output canvas size for a frame aspect (CSS design width 720 @ 2x). */
export function getPreviewCanvasSize(frameWidth, frameHeight, { designWidth = 720, pixelRatio = 2 } = {}) {
  const fw = Math.max(0.01, Number(frameWidth) || 1);
  const fh = Math.max(0.01, Number(frameHeight) || 1);
  const displayWidth = designWidth;
  const displayHeight = displayWidth * (fh / fw);
  const scale = Math.max(1, Number(pixelRatio) || 2);
  return {
    displayWidth,
    displayHeight,
    canvasWidth: Math.max(320, Math.round(displayWidth * scale)),
    canvasHeight: Math.max(240, Math.round(displayHeight * scale)),
    pixelRatio: scale,
  };
}
