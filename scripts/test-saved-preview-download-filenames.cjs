const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'src/app/account/manage/orders/page.js'), 'utf8');

const extract = (name) => {
  const start = source.indexOf(`const ${name} =`);
  assert.ok(start >= 0, `missing ${name}`);
  let i = source.indexOf('=>', start);
  assert.ok(i > start, `missing arrow for ${name}`);
  // Find matching end of arrow function assigned to const (next top-level const/function after this block).
  // Prefer brace-body functions.
  const brace = source.indexOf('{', i);
  assert.ok(brace > i, `missing body for ${name}`);
  let depth = 0;
  for (let p = brace; p < source.length; p += 1) {
    const ch = source[p];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(start, p + 1);
      }
    }
  }
  throw new Error(`unclosed body for ${name}`);
};

const helpers = [
  'getFileExtension',
  'sanitizeFilenamePart',
  'frameDimsFromVariant',
  'frameDimsFromPreviewEntry',
  'imageNumberFromPreviewEntry',
  'buildFrameDownloadFilename',
].map(extract).join('\n');

const context = { module: { exports: {} }, exports: {}, console };
vm.createContext(context);
vm.runInContext(`${helpers}\nmodule.exports = { getFileExtension, sanitizeFilenamePart, frameDimsFromVariant, frameDimsFromPreviewEntry, imageNumberFromPreviewEntry, buildFrameDownloadFilename };`, context);
const {
  frameDimsFromPreviewEntry,
  imageNumberFromPreviewEntry,
  buildFrameDownloadFilename,
} = context.module.exports;

const nameFor = (entry, index, kind, file, variant = '') => {
  const dims = frameDimsFromPreviewEntry(entry, variant);
  const imageNumber = imageNumberFromPreviewEntry(entry, index);
  return buildFrameDownloadFilename({
    kind,
    width: dims?.width,
    height: dims?.height,
    imageNumber,
    file,
  });
};

assert.equal(
  nameFor({ width: 6, height: 4, areaLabel: '6*4 inch' }, 5, 'Original', { name: 'a.jpg' }),
  'original-upload-6-4-inch-6.jpg'
);
assert.equal(
  nameFor({ width: 5, height: 7, areaLabel: 'Photo 5' }, 0, 'Original', { name: 'b.PNG' }),
  'original-upload-5-7-inch-5.png'
);
assert.equal(
  nameFor({ width: 8, height: 6 }, 2, 'Preview', { name: 'c.jpg' }),
  'customized-preview-8-6-inch-3.jpg'
);
assert.equal(
  nameFor({ width: 8, height: 6 }, 2, 'Original', { name: 'c.jpg' }),
  'original-upload-8-6-inch-3.jpg'
);
assert.equal(
  nameFor({ width: 4, height: 6 }, 0, 'Original', { url: '/x.heic', type: 'image/heic' }),
  'original-upload-4-6-inch-1.heic'
);
assert.equal(
  nameFor({ width: 12, height: 10 }, 0, 'Preview', { name: 'p.jpg' }),
  'customized-preview-12-10-inch-1.jpg'
);
assert.equal(
  nameFor({ width: 4, height: 4 }, 3, 'Preview', { name: 'q.jpg' }),
  'customized-preview-4-4-inch-4.jpg'
);
assert.equal(
  nameFor({}, 3, 'Original', { name: 'z.jpg' }, '12 x 10 inch Black'),
  'original-upload-12-10-inch-4.jpg'
);
assert.equal(
  nameFor({}, 0, 'Preview', { name: 'keep-me.webp' }),
  'keep-me.webp'
);

// Matched pair shares size + image number; prefixes differ.
const pairEntry = { width: 8, height: 6, areaLabel: 'Photo 3' };
assert.equal(nameFor(pairEntry, 9, 'Original', { name: 'o.jpg' }), 'original-upload-8-6-inch-3.jpg');
assert.equal(nameFor(pairEntry, 9, 'Preview', { name: 'p.jpg' }), 'customized-preview-8-6-inch-3.jpg');

// Portrait vs landscape must not swap.
assert.equal(nameFor({ width: 4, height: 6 }, 1, 'Original', { name: 'a.jpg' }), 'original-upload-4-6-inch-2.jpg');
assert.equal(nameFor({ width: 6, height: 4 }, 1, 'Original', { name: 'a.jpg' }), 'original-upload-6-4-inch-2.jpg');

console.log('OK: saved preview download filename checks passed');
