/**
 * Keep committed original ↔ saved-preview pairs consistent across Edit/Replace races.
 */

export function getUploadIdentity(upload) {
  if (!upload || typeof upload !== 'object') return '';
  const storagePath = String(upload.storagePath || '').trim();
  if (storagePath) return `storage:${storagePath}`;
  const url = String(upload.url || upload.originalUrl || '').split('?')[0].trim();
  if (url && !url.startsWith('blob:') && !url.startsWith('data:')) return `url:${url}`;
  const preview = String(upload.previewUrl || '').trim();
  if (preview.startsWith('blob:') || preview.startsWith('data:')) return `local:${preview}`;
  return '';
}

/** True when cached Apply output was generated for this exact original upload. */
export function previewCacheMatchesUpload(saved, uploadedFile) {
  if (!saved || !uploadedFile) return false;
  const currentIdentity = getUploadIdentity(uploadedFile);
  if (saved.sourceIdentity && currentIdentity && saved.sourceIdentity !== currentIdentity) {
    return false;
  }
  if (saved.sourceStoragePath && uploadedFile.storagePath) {
    return saved.sourceStoragePath === uploadedFile.storagePath;
  }
  if (saved.sourceUrl && uploadedFile.url) {
    return saved.sourceUrl === uploadedFile.url;
  }
  if (saved.sourceIdentity && currentIdentity) {
    return saved.sourceIdentity === currentIdentity;
  }
  return false;
}

/**
 * Adopt an awaited slot upload only when it is the same photo the Apply started with.
 * Never adopt a newer Replace upload into an older rendered preview.
 */
export function shouldAdoptPendingUpload(applySnapshot = {}, readyUpload = null) {
  if (!readyUpload?.url) return false;
  const readyIdentity = getUploadIdentity(readyUpload);
  const applyIdentity = String(applySnapshot.applyIdentity || '');
  const applyStoragePath = String(applySnapshot.applyStoragePath || '');
  const applySourceUrl = String(applySnapshot.applySourceUrl || '').split('?')[0];

  if (applyStoragePath && readyUpload.storagePath) {
    return applyStoragePath === readyUpload.storagePath;
  }
  if (applySourceUrl && readyUpload.url) {
    const readyUrl = String(readyUpload.url).split('?')[0];
    const readyOriginal = String(readyUpload.originalUrl || '').split('?')[0];
    if (readyUrl === applySourceUrl || readyOriginal === applySourceUrl) return true;
  }
  if (applyIdentity && readyIdentity) {
    // local:blob Apply may resolve to storage:… for the same in-flight upload — allow only when
    // caller already constrained the awaited promise to the Apply-time pending promise.
    if (applyIdentity.startsWith('local:') && readyIdentity.startsWith('storage:')) return true;
    if (applyIdentity.startsWith('local:') && readyIdentity.startsWith('url:')) return true;
    return applyIdentity === readyIdentity;
  }
  // Apply started with only a local blob and no identity markers — allow adopting the
  // Apply-time pending promise result (caller must pass the correct promise).
  if (!applyIdentity && !applyStoragePath && !applySourceUrl) return true;
  return false;
}

/** Abort Apply persist when the live slot no longer holds the photo that was rendered. */
export function slotStillHoldsApplyUpload(applySnapshot = {}, liveUpload = null) {
  if (!liveUpload) return false;
  const liveIdentity = getUploadIdentity(liveUpload);
  const applyIdentity = String(applySnapshot.applyIdentity || '');
  const applyStoragePath = String(applySnapshot.applyStoragePath || '');
  const applySourceUrl = String(applySnapshot.applySourceUrl || '').split('?')[0];
  const applySourceIsLocal = applySourceUrl.startsWith('blob:') || applySourceUrl.startsWith('data:');

  if (applyStoragePath && liveUpload.storagePath) {
    return applyStoragePath === liveUpload.storagePath;
  }
  // Durable URL comparison only when Apply already had a durable source URL.
  if (applySourceUrl && liveUpload.url && !applySourceIsLocal) {
    return String(liveUpload.url).split('?')[0] === applySourceUrl;
  }
  if (applyIdentity && liveIdentity) {
    if (applyIdentity.startsWith('local:') && (liveIdentity.startsWith('storage:') || liveIdentity.startsWith('url:'))) {
      // Same slot progressed from local preview to durable upload — still valid if no Replace.
      // Caller must also enforce persist-token / pendingAtStart so a Replace cannot pass this.
      return true;
    }
    return applyIdentity === liveIdentity;
  }
  return true;
}
