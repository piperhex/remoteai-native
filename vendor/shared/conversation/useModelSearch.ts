import { useState } from 'react';
import type { Model } from './types';

const MODEL_SEARCH_THRESHOLD = 8;

export function useModelSearch(models: Model[]) {
  const [search, setSearch] = useState('');
  const searchable = models.length > MODEL_SEARCH_THRESHOLD;
  const query = searchable ? search.trim().toLowerCase() : '';
  const matches = query ? models.filter(entry =>
    `${entry.displayName || ''} ${entry.model}`.toLowerCase().includes(query)) : models;
  return { search, setSearch, matches, searchable };
}
