/**
 * Cart hydration / auth-sync race + viewing-label regression checks.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const cartPersistSource = read('src/lib/cartPersist.js').replace(/export /g, '');
const persistCtx = { module: { exports: {} }, exports: {}, console };
vm.createContext(persistCtx);
vm.runInContext(`${cartPersistSource}
module.exports = { overlaySignedDisplayUrls, mergeCartItems, stripDisplayOnlyPreviewData };
`, persistCtx);
const { overlaySignedDisplayUrls, mergeCartItems, stripDisplayOnlyPreviewData } = persistCtx.module.exports;

// Newer cart line must survive resign overlay of an older snapshot.
const current = [{
  cartItemId: 'new-item',
  productId: 'p1',
  variant: 'Size: 8*6',
  quantity: 1,
  customFields: {
    'Customer Photos': [{
      url: '/api/customization-upload/original-file/customizations/b.jpg',
      storagePath: 'customizations/b.jpg',
      displayUrl: '',
    }],
  },
}];
const resignedStale = [{
  cartItemId: 'old-item',
  productId: 'p0',
  variant: 'Size: 4*4',
  quantity: 1,
  customFields: {
    'Customer Photos': [{
      url: '/api/customization-upload/original-file/customizations/a.jpg',
      storagePath: 'customizations/a.jpg',
      displayUrl: '/api/customization-upload/customer-file/customizations/a.jpg?exp=9&sig=abc',
    }],
  },
}];
const overlaid = overlaySignedDisplayUrls(current, resignedStale);
assert.equal(overlaid.length, 1);
assert.equal(overlaid[0].cartItemId, 'new-item');
assert.equal(overlaid[0].customFields['Customer Photos'][0].storagePath, 'customizations/b.jpg');

// Matching line gets refreshed displayUrl only.
const withUrls = [{
  cartItemId: 'same',
  productId: 'p1',
  quantity: 1,
  customFields: {
    'Customer Photos': [{
      url: '/api/customization-upload/original-file/customizations/a.jpg',
      storagePath: 'customizations/a.jpg',
      displayUrl: '/api/customization-upload/customer-file/customizations/a.jpg',
    }],
  },
}];
const resignedFresh = [{
  cartItemId: 'same',
  productId: 'p1',
  quantity: 1,
  customFields: {
    'Customer Photos': [{
      url: '/api/customization-upload/original-file/customizations/a.jpg',
      storagePath: 'customizations/a.jpg',
      displayUrl: '/api/customization-upload/customer-file/customizations/a.jpg?exp=99&sig=fresh',
    }],
  },
}];
const refreshed = overlaySignedDisplayUrls(withUrls, resignedFresh);
assert.match(refreshed[0].customFields['Customer Photos'][0].displayUrl, /sig=fresh/);

const merged = mergeCartItems(resignedStale, current);
assert.equal(merged.length, 2);

const cartContext = read('src/context/CartContext.js');
assert.match(cartContext, /cartMutationRef/);
assert.match(cartContext, /overlaySignedDisplayUrls/);
assert.match(cartContext, /applyResignedCartSafely/);
assert.match(cartContext, /persistGuestCart\(snapshot\)/);
assert.match(cartContext, /syncedCustomerRef\.current = session\.user\.id/);
assert.match(cartContext, /Dual-write guest backup|dual-write guest backup|Keep guest backup/i);

const configured = read('src/lib/configuredImages.js');
assert.match(configured, /isSignedCustomerFileUrl/);
assert.match(configured, /unsigned customer-file/);

const interest = read('src/lib/productInterest.js');
assert.match(interest, /People Viewing Now/);
assert.match(interest, /live product views/);

// Evaluate formatInterestLabel
const interestSource = interest.replace(/export /g, '');
const interestCtx = { module: { exports: {} }, exports: {}, console, Math };
vm.createContext(interestCtx);
vm.runInContext(`${interestSource}
module.exports = { formatInterestLabel };
`, interestCtx);
const { formatInterestLabel } = interestCtx.module.exports;
assert.equal(formatInterestLabel(629, {}), '629 People Viewing Now');
assert.equal(formatInterestLabel(752, { labelTemplate: '' }), '752 People Viewing Now');
assert.equal(formatInterestLabel(384, { labelTemplate: '{count} live product views' }), '384 People Viewing Now');
assert.equal(formatInterestLabel(100, { labelTemplate: '{count} shoppers nearby' }), '100 shoppers nearby');

const imagesSource = configured
  .replace(/import \{ isEphemeralMediaUrl \} from '@\/lib\/cartPersist';/, '')
  .replace(/export /g, '');
const imagesCtx = { module: { exports: {} }, exports: {}, console };
vm.createContext(imagesCtx);
vm.runInContext(`${cartPersistSource}
${imagesSource}
module.exports = { customerImageDisplaySources };
`, imagesCtx);
const { customerImageDisplaySources } = imagesCtx.module.exports;

const unsignedOnly = {
  url: '/api/customization-upload/original-file/customizations/a.jpg',
  displayUrl: '/api/customization-upload/customer-file/customizations/a.jpg',
  storagePath: 'customizations/a.jpg',
};
const unsignedSources = customerImageDisplaySources(unsignedOnly);
assert.equal(unsignedSources.length, 0, `expected no unsigned display sources, got ${JSON.stringify(unsignedSources)}`);

const signed = {
  ...unsignedOnly,
  displayUrl: '/api/customization-upload/customer-file/customizations/a.jpg?exp=1&sig=x',
};
assert.ok(customerImageDisplaySources(signed).includes(signed.displayUrl));

console.log('OK: cart hydration race + viewing label checks passed');
