import path from 'path';
import { stat } from 'fs/promises';
import { resolveOriginalStoragePath } from '@/lib/originalUploadHref';
import { statUploadFile } from '@/lib/uploadStorage';

export { resolveOriginalStoragePath, buildOriginalDownloadHref } from '@/lib/originalUploadHref';

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const tag = Object.prototype.toString.call(value);
  if (tag !== '[object Object]') return false;
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(value)) return false;
  if (typeof value._bsontype === 'string') return false;
  const proto = Object.getPrototypeOf(value);
  if (proto === null) return true;
  const ctorName = proto.constructor && proto.constructor.name;
  return !ctorName || ctorName === 'Object';
}

function looksLikeUploadAsset(value) {
  if (!isPlainObject(value)) return false;
  return Boolean(value.url || value.originalUrl || value.storagePath);
}

/**
 * Authoritative original byte length for the asset Download Original returns.
 * Uses storage object size (same source as Content-Length on original-file routes).
 * Does not read file contents into memory.
 */
export async function getVerifiedOriginalByteLength(asset = {}) {
  const relativePath = resolveOriginalStoragePath(asset);
  if (relativePath) {
    const stored = await statUploadFile(relativePath);
    if (stored?.size != null) return stored.size;
  }

  const url = String(asset.originalUrl || asset.url || '').split('?')[0];
  if (url.startsWith('/customizations/') && !url.includes('/previews/')) {
    const filename = path.basename(url);
    try {
      const fileStat = await stat(path.join(process.cwd(), 'public', 'customizations', filename));
      return fileStat.size;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Replace upload `size` with verified storage bytes for Admin labels.
 * If the original object cannot be stated, clear `size` so the UI omits a wrong number.
 * Mutates plain objects in place (lean order payloads).
 */
export async function attachVerifiedOriginalUploadSizes(value) {
  if (Array.isArray(value)) {
    await Promise.all(value.map((entry) => attachVerifiedOriginalUploadSizes(entry)));
    return value;
  }
  if (!isPlainObject(value)) return value;

  if (looksLikeUploadAsset(value) && resolveOriginalStoragePath(value)) {
    const bytes = await getVerifiedOriginalByteLength(value);
    if (bytes != null && Number.isFinite(bytes) && bytes > 0) {
      value.size = bytes;
    } else if (Object.prototype.hasOwnProperty.call(value, 'size')) {
      delete value.size;
    }
  }

  await Promise.all(
    Object.values(value).map((entry) => attachVerifiedOriginalUploadSizes(entry))
  );
  return value;
}
