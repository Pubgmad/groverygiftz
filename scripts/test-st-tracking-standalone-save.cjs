const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const ordersApi = read('src/app/api/orders/[id]/route.js');
const ordersPage = read('src/app/account/manage/orders/page.js');
const opsApi = read('src/app/api/admin/orders/[id]/ops/route.js');

// Standalone Save tracking ID must not require courier handover on PUT /api/orders/[id].
assert.doesNotMatch(ordersApi, /Courier handover must be recorded before tracking details/);
assert.doesNotMatch(ordersApi, /handedOver/);
assert.match(ordersApi, /patch\.trackingNumber !== undefined/);
assert.match(ordersApi, /order\.trackingNumber = patch\.trackingNumber/);

// Courier/ops path may still keep its own handover rules — leave that workflow intact.
assert.match(opsApi, /Courier handover must be recorded before tracking details/);

// UI wiring: independent Save tracking ID button + loading guard.
assert.match(ordersPage, /Save tracking ID/);
assert.match(ordersPage, /updateTracking\(selected\._id, trackingDraft\)/);
assert.match(ordersPage, /trackingSaving/);
assert.match(ordersPage, /Saving…/);
assert.match(ordersPage, /JSON\.stringify\(\{ trackingNumber: nextTracking \}\)/);

// Download Original shows per-entry original file size from stored upload metadata.
const previewStart = ordersPage.indexOf('function SavedPreviewCard');
const previewBlock = ordersPage.slice(previewStart, ordersPage.indexOf('export default function AdminOrdersPage'));
assert.match(previewBlock, /originalSizeText/);
assert.match(previewBlock, /Download Original \(\$\{originalSizeText\}\)/);
assert.match(previewBlock, /formatFileSize\(originalFile\?\.size\)/);
assert.match(previewBlock, /formatFileSize\(legacyOriginal\?\.size\)/);
assert.match(previewBlock, /Download Preview/);
assert.match(previewBlock, /buildFrameDownloadFilename/);
assert.match(ordersPage, /buildOriginalDownloadHref/);
assert.match(ordersPage, /1 KB = 1024 B/);

console.log('OK: ST tracking standalone save + original size label checks passed');
