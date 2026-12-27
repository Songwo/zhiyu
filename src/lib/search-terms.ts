/** Build once per query. The caller supplies a lower-case index of searchable fields. */
export function searchTerms(query: string) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return (index: string) => terms.every((term) => index.includes(term));
}
