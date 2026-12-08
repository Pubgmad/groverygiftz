/**
 * Regression: editor pan/zoom must map to the same canvas composition on any frame size.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'src/lib/previewTransform.js'), 'utf8').replace(/export /g, '');
const ctx = { module: { exports: {} }, exports: {}, console, Math };
vm.createContext(ctx);
vm.runInContext(`${source}
module.exports = {
  normalizePan,
  denormalizePan,
  resolveNormalizedPan,
  commitAdjustmentsWithFrame,
  getPreviewDrawParams,
  getPreviewCanvasSize,
};
`, ctx);
const {
  normalizePan,
  denormalizePan,
  resolveNormalizedPan,
  commitAdjustmentsWithFrame,
  getPreviewDrawParams,
  getPreviewCanvasSize,
} = ctx.module.exports;

// Same screen pan on a narrow phone vs wide desktop must normalize to the same fractions.
const phone = normalizePan(40, -20, 320, 213);
const desktop = normalizePan(90, -45, 720, 480);
assert.ok(Math.abs(phone.nx - 0.125) < 1e-9);
assert.ok(Math.abs(phone.ny - (-20 / 213)) < 1e-9);
assert.ok(Math.abs(desktop.nx - 0.125) < 1e-9);

const committed = commitAdjustmentsWithFrame({ zoom: 2.25, x: 40, y: -20, rotation: 0, orientation: 'landscape' }, 320, 213);
assert.equal(committed.nx, phone.nx);
assert.equal(committed.ny, phone.ny);
assert.equal(committed.panBasisWidth, 320);

const restored = denormalizePan(committed.nx, committed.ny, 720, 480);
assert.ok(Math.abs(restored.x - 90) < 1e-6);

// Canvas draw centers must scale with canvas size from the same nx/ny (not a fixed *2).
const smallCanvas = getPreviewCanvasSize(30, 20, { designWidth: 360, pixelRatio: 1 });
const largeCanvas = getPreviewCanvasSize(30, 20, { designWidth: 720, pixelRatio: 2 });
const drawSmall = getPreviewDrawParams({
  imageWidth: 1200,
  imageHeight: 800,
  canvasWidth: smallCanvas.canvasWidth,
  canvasHeight: smallCanvas.canvasHeight,
  zoom: 2.25,
  rotation: 0,
  nx: committed.nx,
  ny: committed.ny,
});
const drawLarge = getPreviewDrawParams({
  imageWidth: 1200,
  imageHeight: 800,
  canvasWidth: largeCanvas.canvasWidth,
  canvasHeight: largeCanvas.canvasHeight,
  zoom: 2.25,
  rotation: 0,
  nx: committed.nx,
  ny: committed.ny,
});

const smallOffsetX = (drawSmall.centerX - smallCanvas.canvasWidth / 2) / smallCanvas.canvasWidth;
const largeOffsetX = (drawLarge.centerX - largeCanvas.canvasWidth / 2) / largeCanvas.canvasWidth;
assert.ok(Math.abs(smallOffsetX - largeOffsetX) < 1e-9, 'pan fraction must match across canvas sizes');
assert.ok(Math.abs(smallOffsetX - committed.nx) < 1e-9);

// Legacy pixel pan without nx uses panBasisWidth when present.
const legacy = resolveNormalizedPan({ x: 40, y: 0, panBasisWidth: 320, panBasisHeight: 213 });
assert.ok(Math.abs(legacy.nx - 0.125) < 1e-9);

// Old hardcoded *2 bug: pan 40 on phone would become 80px on 1440 canvas (= 80/1440)
// while editor was 40/320 — those fractions differ. Shared model must NOT do that.
const oldBuggyFraction = (40 * 2) / 1440;
assert.notEqual(Number(oldBuggyFraction.toFixed(6)), Number(committed.nx.toFixed(6)));

const productDetail = fs.readFileSync(path.join(root, 'src/components/product/ProductDetail.js'), 'utf8');
assert.match(productDetail, /getPreviewDrawParams/);
assert.match(productDetail, /resolveNormalizedPan/);
assert.match(productDetail, /Saving Preview|save preview/i);
assert.match(productDetail, /previousCommitted/);

const adjuster = fs.readFileSync(path.join(root, 'src/components/product/PhotoAdjuster.js'), 'utf8');
assert.match(adjuster, /commitAdjustmentsWithFrame/);
assert.match(adjuster, /Saving Preview/);

console.log('OK: preview transform shared model checks passed');
