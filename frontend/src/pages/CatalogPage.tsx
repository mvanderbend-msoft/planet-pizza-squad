import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, type Product } from '../api/client';
import { DIETARY_TAGS, dietaryLabels, readDietaryFilters, writeDietaryFilters } from '../api/dietary';
import ProductCard from '../components/ProductCard';

export default function CatalogPage({ category, title, subtitle }: { category: 'pizza' | 'merch'; title: string; subtitle: string }) {
  const [search, setSearch] = useSearchParams();
  const filters = category === 'pizza' ? readDietaryFilters(search) : { valid: true, tags: [] };
  const tagQuery = filters.tags.join(',');
  const requestKey = `${category}:${filters.valid ? tagQuery : 'invalid'}`;
  const [result, setResult] = useState<{ key: string; products?: Product[]; error?: string } | null>(null);
  const current = result?.key === requestKey ? result : null;
  const clearFilters = () => setSearch(writeDietaryFilters(search, []));

  useEffect(() => {
    if (!filters.valid) return;
    const controller = new AbortController();
    let active = true;
    setResult(null);
    api.listProducts(category, filters.tags, controller.signal).then(products => {
      if (active) setResult({ key: requestKey, products });
    }).catch(error => {
      if (active) setResult({ key: requestKey, error: String(error) });
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [category, filters.valid, tagQuery, requestKey]);

  return (
    <div>
      <div className="mb-8">
        <p className="eyebrow">{subtitle}</p>
        <h1 className="mt-2 text-4xl text-alien-700">{title}</h1>
      </div>
      {category === 'pizza' && (
        <fieldset className="mb-6">
          <legend className="mb-2 font-bold text-alien-700">Dietary filters</legend>
          <p className="mb-3 text-sm text-slate-600">Pizzas must match all selected filters. Vegetarian includes dairy.</p>
          <div className="flex flex-wrap gap-2">
            {DIETARY_TAGS.map(tag => (
              <button
                key={tag}
                type="button"
                aria-pressed={filters.tags.includes(tag)}
                disabled={!filters.valid}
                className={`${filters.tags.includes(tag) ? 'btn-primary' : 'btn-secondary'} text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-alien-700`}
                onClick={() => setSearch(writeDietaryFilters(search, filters.tags.includes(tag)
                  ? filters.tags.filter(selected => selected !== tag)
                  : [...filters.tags, tag]))}
              >
                {dietaryLabels[tag].label}
              </button>
            ))}
            {(!filters.valid || filters.tags.length > 0) && (
              <button type="button" className="btn-secondary text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-alien-700" onClick={clearFilters}>
                Clear filters
              </button>
            )}
          </div>
        </fieldset>
      )}
      {!filters.valid && (
        <p role="alert" className="text-red-600">
          Invalid dietary filters. Use Vegetarian, Vegan or Spicy in one lowercase, comma-separated tags parameter. Clear filters to restore the menu.
        </p>
      )}
      {filters.valid && current?.error && <p role="alert" className="text-red-600">Failed to load: {current.error}</p>}
      {filters.valid && !current && <p role="status" className="text-slate-500">Scanning the cosmos…</p>}
      {filters.valid && current?.products?.length === 0 && (
        <div role="status" className="card p-6">
          <p className="text-slate-700">{category === 'pizza' ? 'No pizzas match these filters. Try clearing them to explore the menu.' : 'No merchandise is available right now.'}</p>
          {category === 'pizza' && filters.tags.length === 0 && <button type="button" className="btn-secondary mt-4 text-xs" onClick={clearFilters}>Clear filters</button>}
        </div>
      )}
      {filters.valid && current?.products && current.products.length > 0 && (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {current.products.map((p) => <ProductCard key={p.id} product={p} />)}
        </div>
      )}
    </div>
  );
}
