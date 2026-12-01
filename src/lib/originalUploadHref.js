function normalizeRelativePath(relativePath = '') {
  return String(relativePath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .map((part) => {
      try {
        return decodeURIComponent(part);
      } catch {
        return part;
      }
    })
    .filter(Boolean)
    .join('/');
}

function isPreviewStoragePath(relativePath = '') {
  return normalizeRelativePath(relativePath).startsWith('customizations/previews/');
}

function extractCustomizationPathFromUrl(url = '') {
  const raw = String(url || '');
  const markers = [
    '/api/customization-upload/customer-file/',
    '/api/customization-upload/original-file/',
  ];
  for (const marker of markers) {
    const index = raw.indexOf(marker);
    if (index === -1) continue;
    const encodedPath = raw.slice(index + marker.length).split('?')[0];
    if (!encodedPath) continue;
    return normalizeRelativePath(encodedPath);
  }
  const mediaMarker = '/media/customizations/';
  const mediaIndex = raw.indexOf(mediaMarker);
  if (mediaIndex !== -1) {
    const rest = raw.slice(mediaIndex + mediaMarker.length).split('?')[0];
    if (rest) return normalizeRelativePath(`customizations/${rest}`);
  }
  if (raw.startsWith('customizations/') || raw.startsWith('/customizations/')) {
    return normalizeRelativePath(raw.replace(/^\//, ''));
  }
  return '';
}

function withDownloadName(href, downloadName) {
  if (!href || !downloadName) return href || '';
  try {
    const url = new URL(href, 'https://local.invalid');
    url.searchParams.set('name', downloadName);
    return `${url.pathname}${url.search}`;
  } catch {
    const joiner = href.includes('?') ? '&' : '?';
    return `${href}${joiner}name=${encodeURIComponent(downloadName)}`;
  }
}

/**
 * Resolve the durable original storage path for an upload asset.
 * Never returns HEIC/JPEG display-preview paths under customizations/previews/.
 */
export function resolveOriginalStoragePath(asset = {}) {
  if (!asset || typeof asset !== 'object') return '';

  const fromStorage = normalizeRelativePath(asset.storagePath || '');
  if (fromStorage.startsWith('customizations/') && !isPreviewStoragePath(fromStorage)) {
    return fromStorage;
  }

  for (const candidate of [asset.originalUrl, asset.url]) {
    const extracted = extractCustomizationPathFromUrl(candidate);
    if (extracted.startsWith('customizations/') && !isPreviewStoragePath(extracted)) {
      return extracted;
    }
    const raw = String(candidate || '').split('?')[0];
    if (raw.startsWith('/customizations/') && !raw.includes('/previews/')) {
      return normalizeRelativePath(raw.replace(/^\//, ''));
    }
  }

  return '';
}

/** Same-origin Admin download href for the exact original bytes (not display/preview). */
export function buildOriginalDownloadHref(asset = {}, downloadName = '') {
  if (!asset || typeof asset !== 'object') return '';
  const storagePathValue = resolveOriginalStoragePath(asset);
  const name = downloadName || asset.name || 'original-upload';
  if (storagePathValue) {
    const encoded = storagePathValue.split('/').map(encodeURIComponent).join('/');
    return `/api/customization-upload/original-file/${encoded}?name=${encodeURIComponent(name)}`;
  }

  const originalUrl = String(asset.originalUrl || '').trim();
  if (originalUrl && !originalUrl.includes('/customer-file/') && !originalUrl.includes('/previews/')) {
    return withDownloadName(originalUrl, downloadName);
  }

  const url = String(asset.url || '').trim();
  if (!url) return '';
  if (url.startsWith('/customizations/') && !url.includes('/previews/')) {
    const filename = url.split('?')[0].split('/').pop();
    return `/api/customization-upload/original/${encodeURIComponent(filename)}?name=${encodeURIComponent(name)}`;
  }
  if (url.includes('/original-file/') || url.includes('/original/')) {
    return withDownloadName(url, downloadName);
  }
  // Do not fall back to display/customer-file URLs — those may be HEIC JPEG previews.
  return '';
}
