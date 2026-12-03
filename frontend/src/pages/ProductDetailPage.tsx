import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, formatPrice, type Product } from '../api/client';
import { useCart } from '../context/CartContext';
import { ApiError } from '../api/ApiError';
import ProductRatings from '../components/ProductRatings';
import FavouriteButton from '../components/FavouriteButton';

export default function ProductDetailPage() {
  const { id } = useParams();
  return <ProductDetail key={id} id={Number(id)} />;
}

function ProductDetail({ id }: { id: number }) {
  const navigate = useNavigate();
  const { add } = useCart();
  const [product, setProduct] = useState<Product | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setError(null);
    api.getProduct(id, controller.signal).then(result => {
      if (active) setProduct(result);
    }).catch(error => {
      if (active) setError(error instanceof ApiError && error.status === 404
        ? 'Product not found.' : 'Could not load this product. Please try again.');
    });
    return () => { active = false; controller.abort(); };
  }, [id, attempt]);

  if (error) return <div role="alert" className="text-red-700">{error} <button type="button" className="btn-secondary" onClick={() => setAttempt(value => value + 1)}>Retry product</button></div>;
  if (!product) return <p className="text-slate-500">Loading…</p>;

  return (
    <>
    <div className="grid gap-8 md:grid-cols-2">
      <div className="card overflow-hidden bg-gradient-to-br from-sky2-50 to-alien-50">
        <img
          src={product.image_url}
          alt={product.name}
          className="aspect-square w-full object-cover"
          onError={(e) => ((e.currentTarget as HTMLImageElement).src = '/images/placeholder.svg')}
        />
      </div>
      <div className="flex flex-col gap-4">
        <p className="eyebrow">
          {product.category === 'pizza' ? 'Hand-tossed · Hangar 18' : 'Limited issue · Area 51'}
        </p>
        <h1 className="text-4xl text-alien-700">{product.name}</h1>
        <FavouriteButton product={product} />
        <p className="font-mono text-2xl text-slate-900">{formatPrice(product.price_cents)}</p>
        <p className="text-slate-700">{product.description}</p>
        <div className="mt-4 flex items-center gap-3">
          <label htmlFor="product-quantity" className="font-mono text-sm uppercase text-slate-600">Qty</label>
          <input
            id="product-quantity"
            type="number"
            min={1}
            max={product.stock}
            value={qty}
            onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
            className="input w-20"
          />
          <button
            className="btn-primary"
            onClick={() => {
              add(product, qty);
              navigate('/cart');
            }}
          >
            Add to cart
          </button>
        </div>
      </div>
    </div>
    {product.category === 'pizza' && <ProductRatings key={product.id} product={product} />}
    </>
  );
}
