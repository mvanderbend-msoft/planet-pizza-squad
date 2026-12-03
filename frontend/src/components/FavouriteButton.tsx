import type { Product } from '../api/client';
import { useFavourites } from '../context/FavouritesContext';

export default function FavouriteButton({ product }: { product: Product }) {
  const { has, toggle } = useFavourites();
  const selected = has(product.id);
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`${selected ? 'Remove' : 'Add'} ${product.name} ${selected ? 'from' : 'to'} favourites`}
      className="btn-secondary self-start min-h-11 min-w-11 px-3 text-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-alien-700"
      onClick={() => toggle(product.id)}
    >
      <span aria-hidden="true">{selected ? '♥' : '♡'}</span>
    </button>
  );
}
