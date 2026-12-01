const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const esbuild = require('esbuild');

async function loadModule(entryRel) {
  const entry = path.join(__dirname, '..', entryRel);
  const outfile = path.join(os.tmpdir(), `gg-${path.basename(entryRel).replace(/\W+/g, '-')}-${Date.now()}.cjs`);
  await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile,
    alias: { '@': path.join(__dirname, '..', 'src') },
  });
  // Fresh require each run
  delete require.cache[require.resolve(outfile)];
  return require(outfile);
}

async function main() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gg-original-bytes-'));
  process.env.UPLOAD_STORAGE_DIR = tmpRoot;

  const storageMod = await loadModule('src/lib/uploadStorage.js');
  const hrefMod = await loadModule('src/lib/originalUploadHref.js');
  const bytesMod = await loadModule('src/lib/originalUploadBytes.js');

  const relativePath = 'customizations/sample-original.jpg';
  const absolute = path.join(tmpRoot, relativePath);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  const payload = Buffer.alloc(7706214, 7); // ~7.35 MiB binary
  fs.writeFileSync(absolute, payload);

  const previewRelative = 'customizations/previews/sample-preview.jpg';
  const previewAbs = path.join(tmpRoot, previewRelative);
  fs.mkdirSync(path.dirname(previewAbs), { recursive: true });
  fs.writeFileSync(previewAbs, Buffer.alloc(120000, 3));

  const asset = {
    name: 'wedding.jpg',
    size: 999, // intentionally wrong metadata
    url: `/api/customization-upload/customer-file/${previewRelative}`,
    originalUrl: `/api/customization-upload/original-file/${relativePath}`,
    displayUrl: `/api/customization-upload/customer-file/${previewRelative}`,
    storagePath: relativePath,
    previewStoragePath: previewRelative,
  };

  assert.equal(hrefMod.resolveOriginalStoragePath(asset), relativePath);
  assert.doesNotMatch(hrefMod.resolveOriginalStoragePath(asset), /previews/);

  const verified = await bytesMod.getVerifiedOriginalByteLength(asset);
  assert.equal(verified, payload.length);

  const href = hrefMod.buildOriginalDownloadHref(asset, 'original-upload-12-10-inch-1.jpg');
  assert.match(href, /\/api\/customization-upload\/original-file\/customizations\/sample-original\.jpg/);
  assert.match(href, /name=original-upload-12-10-inch-1\.jpg/);
  assert.doesNotMatch(href, /previews|customer-file/);

  const previewOnly = {
    name: 'preview.jpg',
    size: 120000,
    url: `/api/customization-upload/customer-file/${previewRelative}`,
    storagePath: previewRelative,
    previewStoragePath: previewRelative,
  };
  assert.equal(hrefMod.resolveOriginalStoragePath(previewOnly), '');
  assert.equal(hrefMod.buildOriginalDownloadHref(previewOnly), '');

  const order = {
    items: [{
      customizationPreview: {
        previews: [{
          areaLabel: '12*10 inch',
          width: 12,
          height: 10,
          uploadedFile: { ...asset },
          finalPreviewImage: {
            name: 'preview.jpg',
            size: 120000,
            url: `/media/${previewRelative}`,
            storagePath: previewRelative,
          },
        }],
      },
    }],
  };

  await bytesMod.attachVerifiedOriginalUploadSizes(order);
  assert.equal(order.items[0].customizationPreview.previews[0].uploadedFile.size, payload.length);
  assert.equal(order.items[0].customizationPreview.previews[0].finalPreviewImage.size, 120000);

  assert.equal(`${(payload.length / (1024 * 1024)).toFixed(2)} MB`, '7.35 MB');

  const stated = await storageMod.statUploadFile(relativePath);
  assert.equal(stated.size, payload.length);
  assert.equal(stated.size, verified);

  const missing = {
    items: [{
      customizationPreview: {
        previews: [{
          uploadedFile: {
            name: 'gone.jpg',
            size: 1234567,
            storagePath: 'customizations/does-not-exist.jpg',
            url: '/api/customization-upload/original-file/customizations/does-not-exist.jpg',
            originalUrl: '/api/customization-upload/original-file/customizations/does-not-exist.jpg',
          },
        }],
      },
    }],
  };
  await bytesMod.attachVerifiedOriginalUploadSizes(missing);
  assert.equal(missing.items[0].customizationPreview.previews[0].uploadedFile.size, undefined);

  const ordersPage = fs.readFileSync(path.join(__dirname, '..', 'src/app/account/manage/orders/page.js'), 'utf8');
  assert.match(ordersPage, /from '@\/lib\/originalUploadHref'/);
  assert.match(ordersPage, /buildOriginalDownloadHref/);
  assert.match(ordersPage, /1 KB = 1024 B/);
  assert.match(ordersPage, /formatFileSize\(originalFile\?\.size\)/);
  assert.doesNotMatch(ordersPage, /from '@\/lib\/originalUploadBytes'/);

  const uploadRoute = fs.readFileSync(path.join(__dirname, '..', 'src/app/api/customization-upload/route.js'), 'utf8');
  assert.match(uploadRoute, /size: storedBytes/);
  assert.match(uploadRoute, /fileBuffer\.length/);

  const originalFileRoute = fs.readFileSync(path.join(__dirname, '..', 'src/app/api/customization-upload/original-file/[...path]/route.js'), 'utf8');
  assert.match(originalFileRoute, /export async function HEAD/);
  assert.match(originalFileRoute, /customizations\/previews/);

  const ordersApi = fs.readFileSync(path.join(__dirname, '..', 'src/app/api/orders/route.js'), 'utf8');
  assert.match(ordersApi, /attachVerifiedOriginalUploadSizes/);
  const orderIdApi = fs.readFileSync(path.join(__dirname, '..', 'src/app/api/orders/[id]/route.js'), 'utf8');
  assert.match(orderIdApi, /attachVerifiedOriginalUploadSizes/);

  fs.rmSync(tmpRoot, { recursive: true, force: true });
  console.log('OK: original upload byte verification checks passed', {
    storedBytes: payload.length,
    verifiedBytes: verified,
    downloadContentLengthSource: stated.size,
    binaryLabel: '7.35 MB',
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
