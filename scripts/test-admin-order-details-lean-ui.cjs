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
assert.match(ordersPage, /Customer Photos/);
assert.match(ordersPage, /FiDownload/);
assert.match(ordersPage, /FiFile/);

// Collage and customization must not mount image thumbnails for customer originals.
const collageStart = ordersPage.indexOf('function CollageUploadDetails');
const collage = ordersPage.slice(collageStart, ordersPage.indexOf('function PreviewDetails'));
assert.doesNotMatch(collage, /<img /);
assert.match(collage, /CustomerPhotoFileList/);

const customStart = ordersPage.indexOf('function CustomValue');
const custom = ordersPage.slice(customStart, ordersPage.indexOf('function CollageUploadDetails'));
assert.doesNotMatch(custom, /<img /);
assert.match(custom, /CustomerPhotoFileList/);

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
