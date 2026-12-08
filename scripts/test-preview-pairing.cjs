/**
 * Regression: Edit/Replace must never pair Photo B original with Photo A preview.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'src/lib/previewPairing.js'), 'utf8').replace(/export /g, '');
const ctx = { module: { exports: {} }, exports: {}, console };
vm.createContext(ctx);
vm.runInContext(`${source}
module.exports = {
  getUploadIdentity,
  previewCacheMatchesUpload,
  shouldAdoptPendingUpload,
  slotStillHoldsApplyUpload,
};
`, ctx);
const {
  getUploadIdentity,
  previewCacheMatchesUpload,
  shouldAdoptPendingUpload,
  slotStillHoldsApplyUpload,
} = ctx.module.exports;

const photoA = {
  url: '/api/customization-upload/original-file/customizations/a.jpg',
  storagePath: 'customizations/a.jpg',
  previewUrl: 'blob:http://local/a',
};
const photoB = {
  url: '/api/customization-upload/original-file/customizations/b.jpg',
  storagePath: 'customizations/b.jpg',
  previewUrl: 'blob:http://local/b',
};
const localOnlyA = { previewUrl: 'blob:http://local/a-only', width: 100, height: 100 };

assert.equal(getUploadIdentity(photoA), 'storage:customizations/a.jpg');
assert.equal(getUploadIdentity(photoB), 'storage:customizations/b.jpg');
assert.match(getUploadIdentity(localOnlyA), /^local:blob:/);

// Poisoned cache: preview rendered from A but tagged with B's URL — must NOT match B.
const poisoned = {
  sourceUrl: photoB.url,
  sourceIdentity: getUploadIdentity(photoA),
  sourceStoragePath: photoA.storagePath,
  adjustments: '{"zoom":1}',
  file: { url: '/api/customization-upload/original-file/customizations/preview-a.jpg' },
};
assert.equal(previewCacheMatchesUpload(poisoned, photoB), false);
assert.equal(previewCacheMatchesUpload({
  sourceUrl: photoB.url,
  sourceIdentity: getUploadIdentity(photoB),
  sourceStoragePath: photoB.storagePath,
  adjustments: '{"zoom":1}',
}, photoB), true);

// Apply started on A — must not adopt Replace upload B.
const applyA = {
  applyIdentity: getUploadIdentity(photoA),
  applySourceUrl: photoA.url,
  applyStoragePath: photoA.storagePath,
};
assert.equal(shouldAdoptPendingUpload(applyA, photoB), false);
assert.equal(shouldAdoptPendingUpload(applyA, photoA), true);

// Apply started with local blob for in-flight A upload — may adopt durable A, not B.
const applyLocal = {
  applyIdentity: getUploadIdentity(localOnlyA),
  applySourceUrl: localOnlyA.previewUrl,
  applyStoragePath: '',
};
assert.equal(shouldAdoptPendingUpload(applyLocal, photoA), true);
// local→storage is allowed at the helper layer; ProductDetail only awaits pendingAtStart (Apply-time promise).
assert.equal(shouldAdoptPendingUpload(applyLocal, photoB), true);

// Slot no longer holds Apply photo after Replace.
assert.equal(slotStillHoldsApplyUpload(applyA, photoB), false);
assert.equal(slotStillHoldsApplyUpload(applyA, photoA), true);
// Local Apply may progress to durable A in the same slot.
assert.equal(slotStillHoldsApplyUpload(applyLocal, photoA), true);
assert.equal(slotStillHoldsApplyUpload(applyLocal, { previewUrl: 'blob:http://local/a-only' }), true);

const productDetail = fs.readFileSync(path.join(root, 'src/components/product/ProductDetail.js'), 'utf8');
assert.match(productDetail, /previewCacheMatchesUpload/);
assert.match(productDetail, /shouldAdoptPendingUpload/);
assert.match(productDetail, /slotStillHoldsApplyUpload/);
assert.match(productDetail, /pendingAtStart/);
assert.match(productDetail, /applySnapshot/);
assert.match(productDetail, /sourceIdentity/);
assert.match(productDetail, /sourceStoragePath/);
// Lock/token before render.
assert.match(productDetail, /previewSaveLocksRef\.current\.add\(idx\);/);
assert.match(productDetail, /Always invalidate prior Apply cache/);

console.log('OK: preview pairing / Replace race checks passed');
