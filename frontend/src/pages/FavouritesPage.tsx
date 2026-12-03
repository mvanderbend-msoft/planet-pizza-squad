import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type Product } from '../api/client';
import ProductCard from '../components/ProductCard';
import { useFavourites } from '../context/FavouritesContext';

export default function FavouritesPage() {
  const { productIds, reconcile } = useFavourites();
  const [catalogue, setCatalogue] = useState<Product[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const hasSelection = productIds.length > 0;

  useEffect(() => {
    if (!hasSelection || catalogue !== null) return;
    const controller = new AbortController();
    let active = true;
    setFailed(false);
    api.listProducts(undefined, [], controller.signal).then(products => {
      if (!active) return;
      reconcile(products.map(product => product.id));
      setCatalogue(products);
    }).catch(() => {
      if (active) setFailed(true);
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [hasSelection, catalogue, attempt, reconcile]);

  const products = catalogue?.filter(product => productIds.includes(product.id));
  const empty = !hasSelection || products?.length === 0;

  return (
    <div>
      <div className="mb-8">
        <p className="eyebrow">Saved transmissions</p>
        <h1 className="mt-2 text-4xl text-alien-700">Favourites</h1>
      </div>
      {empty ? (
        <div className="card p-6">
          <p className="text-slate-700">No favourites yet.</p>
          <Link to="/pizzas" className="btn-secondary mt-4">Browse pizzas</Link>
        </div>
      ) : failed ? (
        <div>
          <p role="alert" className="text-red-700">Could not load favourites. Please try again.</p>
          <button type="button" className="btn-secondary mt-4" onClick={() => {
            setFailed(false);
            setAttempt(value => value + 1);
          }}>Retry favourites</button>
        </div>
      ) : products ? (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {products.map(product => <ProductCard key={product.id} product={product} />)}
        </div>
      ) : <p role="status" className="text-slate-500">Loading favourites…</p>}
    </div>
  );
}
