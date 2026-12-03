import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

const STORAGE_KEY = 'planet-pizza-favourites-v1';

type FavouritesContextValue = {
  productIds: readonly number[];
  count: number;
  has: (productId: number) => boolean;
  toggle: (productId: number) => void;
  reconcile: (availableIds: readonly number[]) => void;
  persistenceUnavailable: boolean;
};

const FavouritesContext = createContext<FavouritesContextValue | null>(null);

function restore(): { productIds: number[]; persistenceUnavailable: boolean } {
  let raw: string | null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return { productIds: [], persistenceUnavailable: true };
  }
  let productIds: number[] = [];
  try {
    const stored = raw === null ? null : JSON.parse(raw);
    if (stored && !Array.isArray(stored) && stored.version === 1 && Array.isArray(stored.productIds)) {
      productIds = [...new Set<number>(stored.productIds.filter((id: unknown) =>
        typeof id === 'number' && Number.isSafeInteger(id) && id > 0))];
    }
  } catch {
    // Rejected data stays untouched until a deliberate selection change.
  }
  return { productIds, persistenceUnavailable: false };
}

export function FavouritesProvider({ children }: { children: ReactNode }) {
  const [initial] = useState(restore);
  const [productIds, setProductIds] = useState(initial.productIds);
  const [persistenceUnavailable, setPersistenceUnavailable] = useState(initial.persistenceUnavailable);
  const currentIds = useRef(productIds);
  const storageUnavailable = useRef(initial.persistenceUnavailable);

  const commit = useCallback((next: number[]) => {
    // Event and request callbacks share the latest selection, even before React renders.
    currentIds.current = next;
    setProductIds(next);
    if (storageUnavailable.current) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, productIds: next }));
    } catch {
      storageUnavailable.current = true;
      setPersistenceUnavailable(true);
    }
  }, []);

  const toggle = useCallback((productId: number) => {
    if (!Number.isSafeInteger(productId) || productId <= 0) return;
    const current = currentIds.current;
    commit(current.includes(productId) ? current.filter(id => id !== productId) : [...current, productId]);
  }, [commit]);

  const reconcile = useCallback((availableIds: readonly number[]) => {
    const available = new Set(availableIds);
    commit(currentIds.current.filter(id => available.has(id)));
  }, [commit]);

  return (
    <FavouritesContext.Provider value={{
      productIds, count: productIds.length, has: id => productIds.includes(id),
      toggle, reconcile, persistenceUnavailable,
    }}>
      {children}
    </FavouritesContext.Provider>
  );
}

export function useFavourites(): FavouritesContextValue {
  const context = useContext(FavouritesContext);
  if (!context) throw new Error('useFavourites must be used inside FavouritesProvider');
  return context;
}
