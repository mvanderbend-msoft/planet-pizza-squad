export const DIETARY_TAGS = ['vegetarian', 'vegan', 'spicy'] as const;
export type DietaryTag = typeof DIETARY_TAGS[number];

export const dietaryLabels: Record<DietaryTag, { label: string; icon: string }> = {
  vegetarian: { label: 'Vegetarian', icon: '🥬' },
  vegan: { label: 'Vegan', icon: '🌱' },
  spicy: { label: 'Spicy', icon: '🌶️' },
};

const isTagsKey = (key: string) => key === 'tags' || key.startsWith('tags[');

export function readDietaryFilters(search: URLSearchParams): { valid: boolean; tags: DietaryTag[] } {
  const values = search.getAll('tags');
  if ([...search.keys()].some(key => key.startsWith('tags[')) || values.length > 1) {
    return { valid: false, tags: [] };
  }
  const tokens = !values.length || values[0] === '' ? [] : values[0].split(',');
  if (tokens.some(token => !DIETARY_TAGS.includes(token as DietaryTag))) {
    return { valid: false, tags: [] };
  }
  return { valid: true, tags: DIETARY_TAGS.filter(tag => tokens.includes(tag)) };
}

export function writeDietaryFilters(search: URLSearchParams, tags: readonly DietaryTag[]): URLSearchParams {
  const next = new URLSearchParams(search);
  for (const key of [...next.keys()]) {
    if (isTagsKey(key)) next.delete(key);
  }
  const canonical = DIETARY_TAGS.filter(tag => tags.includes(tag));
  if (canonical.length) next.set('tags', canonical.join(','));
  return next;
}
