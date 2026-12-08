/**
 * Regression: After Apply Changes, upload-card thumbnail must prefer the committed
 * composed preview — never stay on the unedited original.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'src/lib/clientImageUpload.js'), 'utf8')
  .replace(/export /g, '')
  .replace(/await import\('heic-to'\)/g, "Promise.reject(new Error('no heic'))");

const ctx = {
  module: { exports: {} },
  exports: {},
  console,
  URL: { createObjectURL() { return 'blob:x'; }, revokeObjectURL() {} },
  Uint8Array,
  Image: class {},
  setTimeout,
  clearTimeout,
};
vm.createContext(ctx);
vm.runInContext(`${source}
module.exports = { cardUploadUrls, committedCardPreview, previewLoadUrls };
`, ctx);
const { cardUploadUrls, committedCardPreview, previewLoadUrls } = ctx.module.exports;

const original = {
  previewUrl: 'blob:https://local/original',
  displayUrl: '/api/customization-upload/customer-file/customizations/orig.jpg?sig=1',
  url: '/api/customization-upload/original-file/customizations/orig.jpg',
};

const appliedLocal = {
  previewUrl: 'blob:https://local/applied-zoom-2.25',
  type: 'image/jpeg',
  name: 'local-preview.jpg',
};

const appliedDurable = {
  previewUrl: 'blob:https://local/applied-zoom-2.25',
  displayUrl: '/api/customization-upload/customer-file/customizations/preview-applied.jpg?sig=2',
  url: '/api/customization-upload/original-file/customizations/preview-applied.jpg',
};

// Before Apply: card shows original sources.
const before = cardUploadUrls(original, null);
assert.equal(before[0], original.previewUrl);

// After Apply (local blob): composed preview must be first.
const afterLocal = cardUploadUrls(original, appliedLocal);
assert.equal(afterLocal[0], appliedLocal.previewUrl);
assert.ok(afterLocal.includes(original.previewUrl), 'original remains as fallback');

// After durable persist: still prefer composed preview over original.
const afterDurable = cardUploadUrls(original, appliedDurable);
assert.equal(afterDurable[0], appliedLocal.previewUrl);
assert.equal(afterDurable[1], appliedDurable.displayUrl);
assert.notEqual(afterDurable[0], original.url);

// committedCardPreview bumps revision and keeps URLs for React state.
const card1 = committedCardPreview(appliedLocal, 0);
assert.equal(card1.previewUrl, appliedLocal.previewUrl);
assert.equal(card1.revision, 1);
const card2 = committedCardPreview(appliedDurable, card1.revision);
assert.equal(card2.revision, 2);
assert.equal(card2.displayUrl, appliedDurable.displayUrl);
assert.equal(committedCardPreview(null), null);
assert.equal(committedCardPreview({}), null);

// ProductDetail must wire React-state committed previews into the card.
const productDetail = fs.readFileSync(path.join(root, 'src/components/product/ProductDetail.js'), 'utf8');
assert.match(productDetail, /committedPreviewBySlot/);
assert.match(productDetail, /commitSlotPreview/);
assert.match(productDetail, /flushSync/);
assert.match(productDetail, /previewCommitted/);
assert.match(productDetail, /imageRevision/);
assert.match(productDetail, /committedCardPreview/);

const photoCard = fs.readFileSync(path.join(root, 'src/components/product/PhotoUploadCard.js'), 'utf8');
assert.match(photoCard, /previewCommitted/);
assert.match(photoCard, /thumbFit/);
assert.match(photoCard, /imageRevision/);

const adjuster = fs.readFileSync(path.join(root, 'src/components/product/PhotoAdjuster.js'), 'utf8');
assert.match(adjuster, /replaceState/);
assert.match(adjuster, /clearEditorHistoryMarker/);
assert.match(adjuster, /Saving Preview/);
assert.match(adjuster, /commitAdjustmentsWithFrame/);
assert.doesNotMatch(adjuster, /window\.history\.back\(\)/);

// previewLoadUrls still returns originals for canvas Apply.
assert.ok(previewLoadUrls(original).includes(original.previewUrl));

console.log('OK: Apply → card thumbnail prefers committed preview');
