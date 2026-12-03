export function isValidSearchTerm(value: string): boolean {
  const length = value.trim().length;
  return length >= 2 && length <= 50;
}

export function readProductSearch(search: URLSearchParams): { valid: boolean; draft: string; q?: string } {
  const values = search.getAll('q');
  const draft = values[0] ?? '';
  if ([...search.keys()].some(key => key.startsWith('q[')) || values.length > 1) {
    return { valid: false, draft };
  }
  if (!values.length) return { valid: true, draft: '', q: undefined };
  if (!isValidSearchTerm(draft)) return { valid: false, draft };
  return { valid: true, draft, q: draft.trim() };
}

export function writeProductSearch(search: URLSearchParams, q?: string): URLSearchParams {
  if (q !== undefined && !isValidSearchTerm(q)) {
    throw new Error('Invalid q: use one search string of 2-50 characters after trimming');
  }
  const next = new URLSearchParams(search);
  for (const key of [...next.keys()]) {
    if (key === 'q' || key.startsWith('q[')) next.delete(key);
  }
  if (q !== undefined) next.set('q', q.trim());
  return next;
}
