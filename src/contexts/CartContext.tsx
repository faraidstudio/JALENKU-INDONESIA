import React, { createContext, useContext, useState } from 'react';
import type { CartItem, ProductRecord, ProductVariation } from '../types';

interface CartContextValue {
  items: CartItem[];
  drawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  addItem: (product: ProductRecord, variation?: ProductVariation, quantity?: number) => void;
  buyNow: (product: ProductRecord, variation?: ProductVariation, quantity?: number) => void;
  updateQuantity: (productId: string, variationId: string | undefined, qty: number) => void;
  removeItem: (productId: string, variationId?: string) => void;
  clearCart: () => void;
  totalItems: number;
  subtotal: number;
}

const CartContext = createContext<CartContextValue>({
  items: [],
  drawerOpen: false,
  openDrawer: () => {},
  closeDrawer: () => {},
  addItem: () => {},
  buyNow: () => {},
  updateQuantity: () => {},
  removeItem: () => {},
  clearCart: () => {},
  totalItems: 0,
  subtotal: 0,
});

export function getUnitPrice(product: ProductRecord, variation?: ProductVariation): number {
  if (variation) {
    return variation.harga_promo > 0 && variation.harga_promo < variation.harga_jual
      ? variation.harga_promo
      : variation.harga_jual;
  }
  return product.harga_promo > 0 && product.harga_promo < product.harga_jual
    ? product.harga_promo
    : product.harga_jual;
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const addItem = (product: ProductRecord, variation?: ProductVariation, quantity = 1) => {
    setItems((prev) => {
      const idx = prev.findIndex(
        (it) => it.product.product_id === product.product_id && it.variation?.id === variation?.id
      );
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + quantity };
        return copy;
      }
      return [...prev, { product, variation, quantity }];
    });
  };

  const buyNow = (product: ProductRecord, variation?: ProductVariation, quantity = 1) => {
    setItems([{ product, variation, quantity }]);
    setDrawerOpen(false);
  };

  const updateQuantity = (productId: string, variationId: string | undefined, qty: number) => {
    if (qty <= 0) {
      removeItem(productId, variationId);
      return;
    }
    setItems((prev) =>
      prev.map((it) =>
        it.product.product_id === productId && it.variation?.id === variationId
          ? { ...it, quantity: qty }
          : it
      )
    );
  };

  const removeItem = (productId: string, variationId?: string) => {
    setItems((prev) =>
      prev.filter(
        (it) => !(it.product.product_id === productId && it.variation?.id === variationId)
      )
    );
  };

  const clearCart = () => setItems([]);

  const totalItems = items.reduce((acc, it) => acc + it.quantity, 0);
  const subtotal = items.reduce((acc, it) => acc + getUnitPrice(it.product, it.variation) * it.quantity, 0);

  return (
    <CartContext.Provider
      value={{
        items,
        drawerOpen,
        openDrawer: () => setDrawerOpen(true),
        closeDrawer: () => setDrawerOpen(false),
        addItem,
        buyNow,
        updateQuantity,
        removeItem,
        clearCart,
        totalItems,
        subtotal,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  return useContext(CartContext);
}
