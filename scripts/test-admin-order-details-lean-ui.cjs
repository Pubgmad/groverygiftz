const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const ordersPage = read('src/app/account/manage/orders/page.js');
const opsPanel = read('src/components/admin/OrderOpsPanel.js');
const designPanel = read('src/components/admin/OrderDesignSheetsPanel.js');

assert.match(ordersPage, /function CustomerPhotoFileList/);
assert.match(ordersPage, /function CustomerPhotoFileRow/);
assert.match(ordersPage, /originalDownloadHref/);
assert.doesNotMatch(ordersPage, /function CustomerPhotoThumb/);
assert.doesNotMatch(ordersPage, /Download original \{/);
assert.match(ordersPage, /Customer Files \(Originals\)/);
assert.match(ordersPage, /FiDownload/);
assert.match(ordersPage, /FiFile/);
assert.match(ordersPage, /Saved Customization Preview/);
assert.match(ordersPage, /resolveSavedFinalPreviewSrc/);
assert.match(ordersPage, /No saved preview/);
assert.match(ordersPage, /loading="lazy"/);

// Collage and customization must not mount image thumbnails for customer originals.
const collageStart = ordersPage.indexOf('function CollageUploadDetails');
const collage = ordersPage.slice(collageStart, ordersPage.indexOf('function resolveSavedFinalPreviewSrc'));
assert.doesNotMatch(collage, /<img /);
assert.match(collage, /CustomerPhotoFileList/);

const customStart = ordersPage.indexOf('function CustomValue');
const custom = ordersPage.slice(customStart, ordersPage.indexOf('function CollageUploadDetails'));
assert.doesNotMatch(custom, /<img /);
assert.match(custom, /CustomerPhotoFileList/);

// Final saved preview may render an <img>; originals download via entry.uploadedFile only (not as <img> src).
const previewStart = ordersPage.indexOf('function resolveSavedFinalPreviewSrc');
const previewBlock = ordersPage.slice(previewStart, ordersPage.indexOf('export default function AdminOrdersPage'));
assert.match(previewBlock, /<img/);
assert.match(previewBlock, /object-contain/);
assert.match(previewBlock, /loading="lazy"/);
assert.match(previewBlock, /Download Original/);
assert.match(previewBlock, /originalSizeText/);
assert.match(previewBlock, /formatFileSize\(originalFile\?\.size\)/);
assert.match(previewBlock, /Download Preview/);
assert.match(previewBlock, /buildFrameDownloadFilename/);
assert.match(previewBlock, /originalDownloadHref\(originalFile,\s*originalFilename\)|originalDownloadHref\(legacyOriginal,\s*originalFilename\)/);
assert.match(previewBlock, /fullWidth/);
assert.match(previewBlock, /grid-cols-1 gap-2 sm:grid-cols-2/);
assert.match(previewBlock, /Original unavailable/);
assert.match(ordersPage, /buildOriginalDownloadHref/);
assert.doesNotMatch(previewBlock, /src=\{original/);
assert.doesNotMatch(ordersPage, /function CustomerPhotoThumb/);

// Download filenames follow original-upload / customized-preview + WxH inch + image number.
assert.match(ordersPage, /buildFrameDownloadFilename/);
assert.match(ordersPage, /customized-preview/);
assert.match(ordersPage, /original-upload-\$\{w\}-\$\{h\}-inch-\$\{n\}|`\$\{prefix\}-\$\{w\}-\$\{h\}-inch-\$\{n\}`/);
assert.match(ordersPage, /frameDimsFromPreviewEntry/);
assert.match(ordersPage, /imageNumberFromPreviewEntry/);
assert.doesNotMatch(ordersPage, /buildOrderAssetFilename/);

assert.doesNotMatch(opsPanel, /Customer photos by product \/ size/);
assert.match(opsPanel, /Photo replacements/);
assert.match(opsPanel, /<details/);
assert.match(opsPanel, /Courier &amp; Dispatch Details/);
assert.match(opsPanel, /Queue photo replacements/);
assert.match(opsPanel, /Order timeline/);
assert.match(opsPanel, /Revisions/);
assert.match(opsPanel, /\/api\/admin\/orders\/\$\{order\._id\}\/photos/);
assert.match(opsPanel, /\/api\/admin\/orders\/\$\{order\._id\}\/parcels/);

assert.match(designPanel, /<details/);
assert.match(designPanel, /Printing sheets/);
assert.match(designPanel, /Share Preview on WhatsApp/);

// Create WhatsApp Order modal must remain untouched by this lean Admin presentation.
const wa = read('src/components/admin/CreateWhatsAppOrderModal.js');
assert.match(wa, /CreateWhatsAppOrderModal|WhatsApp/);

console.log('OK: Admin Order Details lean UI checks passed');
