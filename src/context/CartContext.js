'use client';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { trackGA4Ecommerce } from '@/lib/ga4';
import {
  isSameCartLine,
  mergeCartItems,
  overlaySignedDisplayUrls,
  persistGuestCart,
  readGuestCart,
  removeGuestCart,
  stripDisplayOnlyPreviewData,
} from '@/lib/cartPersist';
import { reconcileCartAgainstPurchasedItems } from '@/lib/cartReconcile';

const CartContext = createContext();

const normalizeStockLimit = (value) => {
  const limit = Number(value);
  return Number.isFinite(limit) && limit >= 0 ? limit : null;
};

const capQuantity = (quantity, availableStock) => {
  const limit = normalizeStockLimit(availableStock);
  return limit === null ? quantity : Math.min(quantity, limit);
};

export function CartProvider({ children }) {
  const { data: session, status } = useSession();
  const [cart, setCart] = useState([]);
  const cartRef = useRef([]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const localLoadedRef = useRef(false);
  const syncingRef = useRef(false);
  const [localLoaded, setLocalLoaded] = useState(false);
  const [cartSyncing, setCartSyncing] = useState(false);
  const syncedCustomerRef = useRef('');
  const activeCustomerRef = useRef('');
  const persistGenerationRef = useRef(0);
  const persistAbortRef = useRef(null);
  /** Bumped on user cart mutations so stale refresh-display responses cannot replace newer lines. */
  const cartMutationRef = useRef(0);

  const applyCart = (nextCart) => {
    cartRef.current = nextCart;
    setCart(nextCart);
    return nextCart;
  };

  const bumpCartMutation = () => {
    cartMutationRef.current += 1;
    return cartMutationRef.current;
  };

  const applyResignedCartSafely = (resignedCart, mutationAtStart) => {
    if (!Array.isArray(resignedCart)) return;
    if (cartMutationRef.current === mutationAtStart) {
      applyCart(resignedCart);
      return;
    }
    // User changed the cart while resign was in flight — keep newer lines, only refresh display URLs.
    applyCart(overlaySignedDisplayUrls(cartRef.current || [], resignedCart));
  };

  useEffect(() => {
    let cancelled = false;
    const savedCart = readGuestCart();
    const hydrate = async () => {
      if (!savedCart.length) {
        if (!cancelled) {
          localLoadedRef.current = true;
          setLocalLoaded(true);
        }
        return;
      }
      const mutationAtStart = cartMutationRef.current;
      applyCart(savedCart);
      try {
        const res = await fetch('/api/customization-upload/refresh-display', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cart: stripDisplayOnlyPreviewData(savedCart) }),
        });
        if (res.ok) {
          const data = await res.json();
          if (!cancelled && Array.isArray(data.cart)) {
            applyResignedCartSafely(data.cart, mutationAtStart);
          }
        }
      } catch {}
      if (!cancelled) {
        localLoadedRef.current = true;
        setLocalLoaded(true);
      }
    };
    hydrate();
    const persistOnLeave = () => {
      const snapshot = cartRef.current || [];
      if (snapshot.length) persistGuestCart(snapshot);
    };
    window.addEventListener('pagehide', persistOnLeave);
    window.addEventListener('beforeunload', persistOnLeave);
    return () => {
      cancelled = true;
      persistOnLeave();
      window.removeEventListener('pagehide', persistOnLeave);
      window.removeEventListener('beforeunload', persistOnLeave);
    };
  }, []);

  useEffect(() => {
    if (status !== 'authenticated' || session?.user?.type !== 'customer' || !session.user.id || !localLoaded) return;
    if (syncedCustomerRef.current === session.user.id || syncingRef.current) return;

    syncingRef.current = true;
    setCartSyncing(true);
    const mutationAtStart = cartMutationRef.current;
    fetch('/api/customers/saved-lists')
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then(async (data) => {
        const guestCart = mergeCartItems(cartRef.current || [], readGuestCart());
        let merged = mergeCartItems(data.cart || [], guestCart);
        try {
          const refreshRes = await fetch('/api/customization-upload/refresh-display', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ cart: stripDisplayOnlyPreviewData(merged) }),
          });
          if (refreshRes.ok) {
            const refreshed = await refreshRes.json();
            if (Array.isArray(refreshed.cart)) {
              if (cartMutationRef.current === mutationAtStart) {
                merged = refreshed.cart;
              } else {
                // Preserve any items added during resign; only overlay signed display URLs.
                const latest = mergeCartItems(cartRef.current || [], readGuestCart());
                merged = overlaySignedDisplayUrls(mergeCartItems(latest, merged), refreshed.cart);
              }
            }
          }
        } catch {}
        // Final merge immediately before apply/PUT so late Add-to-Cart wins.
        merged = mergeCartItems(merged, mergeCartItems(cartRef.current || [], readGuestCart()));
        applyCart(merged);
        try {
          const saveRes = await fetch('/api/customers/saved-lists', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ cart: stripDisplayOnlyPreviewData(merged) }),
          });
          if (saveRes.ok && cartMutationRef.current === mutationAtStart) {
            removeGuestCart();
          } else if (saveRes.ok) {
            // Newer local mutations may still need guest backup until their PUT lands.
            persistGuestCart(cartRef.current || []);
          }
        } catch {}
        syncedCustomerRef.current = session.user.id;
        activeCustomerRef.current = session.user.id;
      })
      .catch(() => {
        const guestCart = mergeCartItems(cartRef.current || [], readGuestCart());
        if (guestCart.length) {
          applyCart(guestCart);
          persistGuestCart(guestCart);
        }
        // Mark synced so cartReady is not stuck false forever after a GET failure.
        syncedCustomerRef.current = session.user.id;
        activeCustomerRef.current = session.user.id;
      })
      .finally(() => {
        syncingRef.current = false;
        setCartSyncing(false);
      });
  }, [status, session?.user?.id, session?.user?.type, localLoaded]);

  useEffect(() => {
    const activeCustomerId = status === 'authenticated' && session?.user?.type === 'customer' ? session.user.id : '';
    if (activeCustomerId) {
      activeCustomerRef.current = activeCustomerId;
      return;
    }
    if (status !== 'loading' && activeCustomerRef.current) {
      // Keep the current cart as a guest snapshot so customization images stay visible after logout.
      const snapshot = stripDisplayOnlyPreviewData(cartRef.current || []);
      activeCustomerRef.current = '';
      syncedCustomerRef.current = '';
      syncingRef.current = false;
      if (snapshot.length) {
        persistGuestCart(snapshot);
        applyCart(snapshot);
      } else {
        removeGuestCart();
        applyCart([]);
      }
    }
  }, [status, session?.user?.id, session?.user?.type]);

  const persistCartNow = (items, { authenticated } = {}) => {
    const snapshot = stripDisplayOnlyPreviewData(items || []);
    persistGenerationRef.current += 1;
    const generation = persistGenerationRef.current;
    const isCustomer = authenticated ?? (status === 'authenticated' && session?.user?.type === 'customer' && session.user.id);
    if (!isCustomer) {
      persistGuestCart(snapshot);
      return;
    }
    // Dual-write guest backup until Mongo sync for this session is confirmed (or while syncing).
    if (!syncedCustomerRef.current || syncingRef.current || syncedCustomerRef.current !== session?.user?.id) {
      persistGuestCart(snapshot);
    }
    persistAbortRef.current?.abort();
    const controller = new AbortController();
    persistAbortRef.current = controller;
    fetch('/api/customers/saved-lists', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cart: snapshot }),
      signal: controller.signal,
    }).then((res) => {
      if (res.ok && generation === persistGenerationRef.current && syncedCustomerRef.current) {
        removeGuestCart();
      }
    }).catch(() => {
      // Keep guest backup on failure so refresh/Back can restore the cart.
      if (snapshot.length) persistGuestCart(snapshot);
    });
  };

  const flushGuestCart = () => {
    const snapshot = cartRef.current || [];
    if (snapshot.length) persistGuestCart(snapshot);
  };

  useEffect(() => {
    if (!localLoadedRef.current) return;
    const isCustomer = status === 'authenticated' && session?.user?.type === 'customer' && session.user.id;
    if (!isCustomer) {
      if ((cartRef.current || []).length) persistGuestCart(cartRef.current);
      return;
    }

    if (syncingRef.current || syncedCustomerRef.current !== session.user.id) return;
    const generation = persistGenerationRef.current;
    const timer = setTimeout(() => {
      if (generation !== persistGenerationRef.current) return;
      persistCartNow(cartRef.current, { authenticated: true });
    }, 350);
    return () => clearTimeout(timer);
  }, [cart, status, session?.user?.id, session?.user?.type, cartSyncing]);

  const addToCart = (item, options = {}) => {
    bumpCartMutation();
    const prev = cartRef.current || [];
    const existing = !item.cartItemId && prev.find((entry) => isSameCartLine(entry, item.productId, item.variant));
    let nextCart;
    if (existing) {
      nextCart = prev.map((entry) => (isSameCartLine(entry, item.productId, item.variant)
        ? { ...entry, quantity: capQuantity(entry.quantity + item.quantity, item.availableStock ?? entry.availableStock) }
        : entry
      ));
    } else {
      nextCart = [...prev, { ...item, quantity: capQuantity(item.quantity, item.availableStock) }];
    }
    applyCart(nextCart);
    persistCartNow(nextCart);
    const addedLine = nextCart.find((entry) => isSameCartLine(entry, item.productId, item.variant, item.cartItemId));
    const addedQuantity = Number(addedLine?.quantity || 0) - Number(existing?.quantity || 0);
    if (addedQuantity > 0) trackGA4Ecommerce('add_to_cart', [{ ...addedLine, quantity: addedQuantity }]);
    if (options.openDrawer !== false) setIsCartOpen(true);
    return addedQuantity;
  };

  const removeFromCart = (productId, variant, cartItemId) => {
    bumpCartMutation();
    const removed = (cartRef.current || []).filter((item) => isSameCartLine(item, productId, variant, cartItemId));
    const nextCart = (cartRef.current || []).filter((item) => !isSameCartLine(item, productId, variant, cartItemId));
    applyCart(nextCart);
    persistCartNow(nextCart);
    if (removed.length) trackGA4Ecommerce('remove_from_cart', removed);
  };

  const updateQuantity = (productId, variant, quantity, cartItemId) => {
    if (quantity <= 0) return removeFromCart(productId, variant, cartItemId);
    bumpCartMutation();
    const previous = (cartRef.current || []).filter((item) => isSameCartLine(item, productId, variant, cartItemId));
    const nextCart = (cartRef.current || []).map((item) => (
      isSameCartLine(item, productId, variant, cartItemId)
        ? { ...item, quantity: capQuantity(quantity, item.availableStock) }
        : item
    ));
    applyCart(nextCart);
    persistCartNow(nextCart);
    previous.forEach((item) => {
      const updated = nextCart.find((entry) => isSameCartLine(entry, item.productId, item.variant, cartItemId));
      const difference = Number(updated?.quantity || 0) - Number(item.quantity || 0);
      if (difference) trackGA4Ecommerce(difference > 0 ? 'add_to_cart' : 'remove_from_cart', [{ ...item, quantity: Math.abs(difference) }]);
    });
  };

  const clearCart = () => {
    bumpCartMutation();
    applyCart([]);
    removeGuestCart();
    persistCartNow([]);
  };

  const removePurchasedCartItems = (purchasedItems = []) => {
    bumpCartMutation();
    const nextCart = reconcileCartAgainstPurchasedItems(cartRef.current || [], purchasedItems);
    applyCart(nextCart);
    if (!nextCart.length) removeGuestCart();
    persistCartNow(nextCart);
    return nextCart;
  };

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartTotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const currentCustomerId = status === 'authenticated' && session?.user?.type === 'customer' ? session.user.id : '';
  const cartReady = localLoaded && (!currentCustomerId || (syncedCustomerRef.current === currentCustomerId && !cartSyncing));

  return (
    <CartContext.Provider value={{
      cart,
      addToCart,
      removeFromCart,
      updateQuantity,
      clearCart,
      removePurchasedCartItems,
      flushGuestCart,
      cartCount,
      cartTotal,
      cartReady,
      cartSyncing,
      isCartOpen,
      setIsCartOpen,
    }}
    >
      {children}
    </CartContext.Provider>
  );
}

export const useCart = () => useContext(CartContext);
