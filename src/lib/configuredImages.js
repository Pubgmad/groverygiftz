import { isEphemeralMediaUrl } from '@/lib/cartPersist';

const hasUrl = (value) => value && typeof value === 'object' && typeof value.url === 'string' && value.url.trim();

const customerFileUrlFromOriginal = (url = '') => {
  const raw = String(url || '');
  const marker = '/api/customization-upload/original-file/';
  const index = raw.indexOf(marker);
  if (index === -1) return '';
  const encodedPath = raw.slice(index + marker.length).split('?')[0];
  return encodedPath ? `/api/customization-upload/customer-file/${encodedPath}` : '';
};

const customerFileUrlFromStoragePath = (relativePath = '') => {
  const path = String(relativePath || '').replace(/^\/+/, '');
  if (!path.startsWith('customizations/')) return '';
  return `/api/customization-upload/customer-file/${path.split('/').filter(Boolean).map(encodeURIComponent).join('/')}`;
};

const isOriginalFileUrl = (url = '') => String(url || '').includes('/api/customization-upload/original-file/');
const isHeicLikeUrl = (url = '') => /\.(heic|heif)(\?|#|$)/i.test(String(url || '').split('?')[0]);
const isCustomerFileUrl = (url = '') => String(url || '').includes('/api/customization-upload/customer-file/');
/** Guest thumbs 401 without ?sig= — never treat unsigned customer-file paths as display sources. */
const isSignedCustomerFileUrl = (url = '') => isCustomerFileUrl(url) && /[?&]sig=/.test(String(url || ''));

const firstDurable = (...candidates) => {
  for (const candidate of candidates) {
    const url = String(candidate || '').trim();
    if (url && !isEphemeralMediaUrl(url)) return url;
  }
  return '';
};

const pushDisplaySrc = (urls, seen, value, { allowEphemeral = false, allowOriginalFile = false } = {}) => {
  const url = String(value || '').trim();
  if (!url || seen.has(url)) return;
  if (!allowEphemeral && isEphemeralMediaUrl(url)) return;
  if (!allowOriginalFile && isOriginalFileUrl(url)) return;
  // Unsigned customer-file URLs always 401 for guests — skip them.
  if (isCustomerFileUrl(url) && !isSignedCustomerFileUrl(url)) return;
  seen.add(url);
  urls.push(url);
};

/**
 * Cart/admin <img> candidates. Blob/data first (same-session after Add to Cart),
 * then signed JPEG displayUrl. Never use original-file (admin-only attachment)
 * or unsigned customer-file reconstructions (guest 401 → "Unavailable").
 */
export const customerImageDisplaySources = (asset) => {
  if (!asset) return [];
  if (typeof asset === 'string') {
    const url = asset.trim();
    if (!url || isEphemeralMediaUrl(url) || isOriginalFileUrl(url)) return [];
    if (isCustomerFileUrl(url) && !isSignedCustomerFileUrl(url)) return [];
    return [url];
  }
  const urls = [];
  const seen = new Set();
  pushDisplaySrc(urls, seen, asset.previewUrl, { allowEphemeral: true });
  if (!isHeicLikeUrl(asset.displayUrl)) {
    pushDisplaySrc(urls, seen, asset.displayUrl);
  }
  // Only push reconstructed customer-file paths when they somehow already include a signature.
  // Prefer previewStoragePath (JPEG for HEIC) over original HEIC storage.
  for (const candidate of [
    customerFileUrlFromStoragePath(asset.previewStoragePath),
    customerFileUrlFromOriginal(asset.url),
    customerFileUrlFromOriginal(asset.originalUrl),
    customerFileUrlFromStoragePath(asset.storagePath),
  ]) {
    if (isSignedCustomerFileUrl(candidate)) pushDisplaySrc(urls, seen, candidate);
  }
  if (!isHeicLikeUrl(asset.url)) pushDisplaySrc(urls, seen, asset.url);
  if (!isHeicLikeUrl(asset.displayUrl)) pushDisplaySrc(urls, seen, asset.displayUrl);
  return urls;
};

const displayUrlFor = (asset) => customerImageDisplaySources(asset)[0] || '';

export const customerImageDisplaySrc = (asset) => displayUrlFor(asset);

const linkUrlFor = (asset) => firstDurable(
  asset?.originalUrl,
  asset?.url,
  asset?.displayUrl,
) || String(asset?.previewUrl || '').trim();

export const isConfiguredImageAsset = (value) => hasUrl(value);

export const isImageAsset = (asset) => {
  const type = String(asset?.type || '').toLowerCase();
  const url = String(displayUrlFor(asset) || '').toLowerCase();
  if (type.startsWith('image/')) return true;
  if (url.startsWith('data:image/') || url.startsWith('blob:')) return true;
  // Include HEIC/HEIF so cart UI still attempts display (displayUrl should be JPEG preview).
  return /\.(png|jpe?g|webp|gif|avif|svg|heic|heif)(\?|#|$)/.test(url)
    || url.includes('/api/customization-upload/customer-file/')
    || url.includes('/api/customization-upload/original-file/');
};

const normalizeAsset = (asset, caption) => {
  if (!asset) return null;
  if (typeof asset === 'string') {
    const sources = customerImageDisplaySources(asset);
    if (!sources.length) return null;
    return { url: sources[0], displaySources: sources, name: caption, caption, type: 'image' };
  }
  if (!hasUrl(asset) && !String(asset?.previewUrl || '').trim()) return null;
  const sources = customerImageDisplaySources(asset);
  if (!sources.length) return null;
  return {
    url: sources[0],
    displaySources: sources,
    originalUrl: linkUrlFor(asset),
    name: asset.name || caption,
    type: asset.type || '',
    caption,
  };
};

const pushSection = (sections, label, assets) => {
  const normalized = (assets || []).map((asset, index) => normalizeAsset(asset, asset?.caption || `${label} ${index + 1}`)).filter(Boolean);
  if (normalized.length > 0) sections.push({ label, items: normalized });
};

const collectCustomFieldSections = (sections, customFields) => {
  if (!customFields || typeof customFields !== 'object') return;

  Object.entries(customFields).forEach(([label, value]) => {
    if (label === 'Variant Label Uploads' && value && typeof value === 'object' && !Array.isArray(value)) {
      Object.entries(value).forEach(([variantLabel, upload]) => {
        const asset = normalizeAsset(upload, upload?.label || variantLabel);
        if (asset) pushSection(sections, `Variant: ${upload?.label || variantLabel}`, [asset]);
      });
      return;
    }

    if (Array.isArray(value)) {
      pushSection(sections, label, value);
      return;
    }

    if (isConfiguredImageAsset(value)) {
      pushSection(sections, label, [value]);
      return;
    }

    if (value && typeof value === 'object') {
      Object.entries(value).forEach(([childLabel, childValue]) => {
        if (Array.isArray(childValue)) pushSection(sections, `${label}: ${childLabel}`, childValue);
        else if (isConfiguredImageAsset(childValue)) pushSection(sections, `${label}: ${childValue.label || childLabel}`, [childValue]);
      });
    }
  });
};

const collectPreviewSections = (sections, preview, { preferFinalOnly = false } = {}) => {
  const previews = Array.isArray(preview?.previews) ? preview.previews : [];

  if (!preferFinalOnly && isConfiguredImageAsset(preview?.uploadedFile)) {
    pushSection(sections, 'Uploaded photo', [{ ...preview.uploadedFile, caption: 'Original upload' }]);
  }

  previews.forEach((entry, index) => {
    const label = entry.areaLabel || `Preview ${index + 1}`;
    const assets = [];
    const hasFinal = Boolean(entry.finalPreviewImage?.url)
      || (entry.finalPreviewDataUrl && !isEphemeralMediaUrl(entry.finalPreviewDataUrl));
    if (hasFinal) {
      if (entry.finalPreviewImage?.url) {
        assets.push({
          ...entry.finalPreviewImage,
          caption: 'Saved preview',
          composedPreview: true,
        });
      } else {
        assets.push({
          url: entry.finalPreviewDataUrl,
          type: 'image/jpeg',
          caption: 'Saved preview',
          name: `${label} saved preview`,
          composedPreview: true,
        });
      }
      if (!preferFinalOnly && entry.uploadedFile?.url) {
        assets.push({ ...entry.uploadedFile, caption: 'Original upload' });
      }
    } else if (entry.uploadedFile?.url) {
      assets.push({ ...entry.uploadedFile, caption: 'Original upload' });
    }
    pushSection(sections, `Saved preview: ${label}`, assets);
  });
};

/**
 * Cart/checkout customization sections.
 * Prefer committed final previews; originals are secondary labels only.
 */
export const getConfiguredImageSections = (item, {
  includeCollage = false,
  includeProductImages = true,
  preferFinalPreviews = true,
} = {}) => {
  const sections = [];
  const hasFinalPreviews = Array.isArray(item?.customizationPreview?.previews)
    && item.customizationPreview.previews.some((entry) => entry?.finalPreviewImage?.url || entry?.finalPreviewDataUrl);

  if (preferFinalPreviews && hasFinalPreviews) {
    collectPreviewSections(sections, item.customizationPreview, { preferFinalOnly: false });
  } else {
    collectCustomFieldSections(sections, item?.customFields);
    collectPreviewSections(sections, item?.customizationPreview);
  }

  if (includeCollage && Array.isArray(item?.collageUploads)) {
    item.collageUploads.forEach((group) => pushSection(sections, `Collage: ${group.label || 'Photos'}`, group.images || []));
  }

  if (includeProductImages) {
    const productImages = Array.isArray(item?.images) && item.images.length > 0 ? item.images : [item?.image].filter(Boolean);
    pushSection(sections, 'Product images', productImages.map((url, index) => ({ url, type: 'image', caption: `Product image ${index + 1}` })));
  }

  return sections;
};
