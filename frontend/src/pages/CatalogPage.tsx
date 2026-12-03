import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import { api, type Product } from '../api/client';
import { DIETARY_TAGS, dietaryLabels, readDietaryFilters, writeDietaryFilters, type DietaryTag } from '../api/dietary';
import { isValidSearchTerm, readProductSearch, writeProductSearch } from '../api/search';
import ProductCard from '../components/ProductCard';

export default function CatalogPage({ category, title, subtitle }: { category: 'pizza' | 'merch'; title: string; subtitle: string }) {
  const [search, setSearch] = useSearchParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  const searchId = useId();
  const filters = category === 'pizza' ? readDietaryFilters(search) : { valid: true, tags: [] };
  const query = readProductSearch(search);
  const [draft, setDraft] = useState(query.valid ? query.q ?? '' : query.draft);
  const invalidDraft = draft.trim().length > 0 && !isValidSearchTerm(draft);
  const pendingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ search, category });
  const previous = useRef({ location, category });
  const tagWrite = useRef<string | null>(null);
  const tagWriteCount = useRef(0);
  const cancelPending = useCallback(() => {
    if (pendingTimer.current !== null) clearTimeout(pendingTimer.current);
    pendingTimer.current = null;
  }, []);

  useLayoutEffect(() => {
    latest.current = { search, category };
    if (previous.current.location !== location || previous.current.category !== category) {
      // Only our own tag PUSH preserves a draft; POP and external navigation always restore the URL.
      const ownTagEdit = navigationType === 'PUSH' && tagWrite.current !== null &&
        location.state?.catalogTagEdit === tagWrite.current && previous.current.category === category;
      tagWrite.current = null;
      if (!ownTagEdit) {
        cancelPending();
        setDraft(query.valid ? query.q ?? '' : query.draft);
      }
    }
    previous.current = { location, category };
  }, [location, navigationType, category, search, query.valid, query.q, query.draft, cancelPending]);
  useLayoutEffect(() => cancelPending, [cancelPending]);

  const clearSearch = () => {
    cancelPending();
    setDraft('');
    const next = writeProductSearch(latest.current.search);
    if (next.toString() !== latest.current.search.toString()) setSearch(next);
  };
  const editSearch = (value: string) => {
    cancelPending();
    setDraft(value);
    if (!value.trim()) {
      clearSearch();
      return;
    }
    if (!isValidSearchTerm(value)) return;
    const timer = setTimeout(() => {
      if (pendingTimer.current !== timer) return;
      pendingTimer.current = null;
      // Tag changes may have happened since typing started: never commit an old URL snapshot.
      const next = writeProductSearch(latest.current.search, value);
      if (next.toString() !== latest.current.search.toString()) setSearch(next);
    }, 300);
    pendingTimer.current = timer;
  };
  const updateTags = (tags: readonly DietaryTag[]) => {
    const token = `${searchId}-${++tagWriteCount.current}`;
    tagWrite.current = token;
    setSearch(writeDietaryFilters(search, tags), {
      state: { ...location.state, catalogTagEdit: token },
    });
  };
  const clearFilters = () => updateTags([]);
  const tagQuery = filters.tags.join(',');
  const requestKey = JSON.stringify([category, filters.valid, tagQuery, query.valid, query.q,
    query.valid ? null : [...search].filter(([key]) => key === 'q' || key.startsWith('q['))]);
  // A fresh owner also distinguishes A → B → A, before the next request effect can run.
  const owner = useMemo(() => ({ key: requestKey }), [requestKey]);
  const [result, setResult] = useState<{ owner: typeof owner; products?: Product[]; error?: string } | null>(null);
  const current = result?.owner === owner ? result : null;
  const validURL = filters.valid && query.valid;

  useEffect(() => {
    if (!validURL) return;
    const controller = new AbortController();
    let active = true;
    setResult(null);
    api.listProducts(category, filters.tags, controller.signal, query.q).then(products => {
      if (active) setResult({ owner, products });
    }).catch(error => {
      if (active) setResult({ owner, error: String(error) });
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [category, validURL, tagQuery, query.q, owner]);

  return (
    <div>
      <div className="mb-8">
        <p className="eyebrow">{subtitle}</p>
        <h1 className="mt-2 text-4xl text-alien-700">{title}</h1>
      </div>
      <div role="search" className="mb-6">
        <label htmlFor={searchId} className="mb-2 block font-bold text-alien-700">Search products</label>
        <div className="flex flex-wrap gap-2">
          <input
            id={searchId}
            type="search"
            value={draft}
            onChange={event => editSearch(event.target.value)}
            aria-invalid={!query.valid || invalidDraft}
            aria-describedby={`${searchId}-guidance${!query.valid ? ` ${searchId}-error` : ''}`}
            className="rounded-lg border border-alien-200 bg-white px-3 py-2 text-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-alien-700"
          />
          <button type="button" className="btn-secondary" onClick={clearSearch}>Clear search</button>
        </div>
        <p id={`${searchId}-guidance`} role={invalidDraft ? 'alert' : undefined} className={`mt-2 text-sm ${invalidDraft ? 'text-red-600' : 'text-slate-600'}`}>
          Search names and descriptions using 2–50 characters after trimming.
        </p>
        {!query.valid && (
          <p id={`${searchId}-error`} role="alert" className="mt-2 text-red-600">
            Invalid search URL. Use one search term of 2–50 characters. Edit the search or Clear search to restore the menu.
          </p>
        )}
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
                onClick={() => updateTags(filters.tags.includes(tag)
                  ? filters.tags.filter(selected => selected !== tag)
                  : [...filters.tags, tag])}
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
      {validURL && current?.error && <p role="alert" className="text-red-600">Failed to load: {current.error}</p>}
      {validURL && !current && <p role="status" className="text-slate-500">Scanning the cosmos…</p>}
      {validURL && !invalidDraft && current?.products?.length === 0 && (
        <div role="status" className="card p-6">
          <p className="text-slate-700">{query.q ? `No products match '${query.q}'` : category === 'pizza' ? 'No pizzas match these filters. Try clearing them to explore the menu.' : 'No merchandise is available right now.'}</p>
          {query.q
            ? <button type="button" className="btn-secondary mt-4 text-xs" onClick={clearSearch}>Clear search</button>
            : category === 'pizza' && filters.tags.length === 0 && <button type="button" className="btn-secondary mt-4 text-xs" onClick={clearFilters}>Clear filters</button>}
        </div>
      )}
      {validURL && current?.products && current.products.length > 0 && (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {current.products.map((p) => <ProductCard key={p.id} product={p} />)}
        </div>
      )}
    </div>
  );
}
