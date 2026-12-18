import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  accountKey, available, imageChoices, sameSelection, validModels, validSelection, validSnapshot,
  type ImageChoice, type ImageRoute, type ImageSelection, type ImageSettings, type ImageSettingsApi,
} from './imageChoices';

export type { ImageChoice, ImageRoute, ImageSelection, ImageSettings, ImageSettingsApi } from './imageChoices';

type Lookup = { id: string; status: 'loading' | 'error' | 'ready'; models: string[] };

function useInputModels(api: ImageSettingsApi) {
  const [lookup, setLookup] = useState<Lookup>();
  const revision = useRef(0);
  const reset = useCallback(() => { revision.current++; setLookup(undefined); }, []);
  const read = async (id: string) => {
    const current = ++revision.current;
    setLookup({ id, status: 'loading', models: [] });
    try {
      const models = await api.inputModels(id);
      if (!validModels(models)) throw new Error('client.imageGeneration.modelsError');
      if (current === revision.current) setLookup({ id, status: 'ready', models });
    } catch {
      if (current === revision.current) setLookup({ id, status: 'error', models: [] });
    }
  };
  return { lookup, reset, read };
}

function visibleRows(rows: ImageChoice[], query: string, pinned?: string) {
  const term = query.trim().toLowerCase();
  const matches = (text: string) => text.toLowerCase().includes(term);
  const result = rows.flatMap(row => {
    if (!term || matches(row.title) || matches(row.plan)) return [row];
    const models = row.models.filter(matches);
    return models.length ? [{ ...row, models }] : [];
  });
  const at = result.findIndex(row => row.key === pinned);
  if (at > 0) result.unshift(...result.splice(at, 1));
  return result;
}

function selectionFor(snapshot: ImageSettings | null, route: ImageRoute) {
  return route === 'input' ? snapshot?.inputSelection : snapshot?.selection;
}

/** Reads, saves and optional model lookups are scoped to the connected computer. */
export function useImageAccounts(api: ImageSettingsApi, privacy = false) {
  const [snapshot, setSnapshot] = useState<ImageSettings | null>(null);
  const [route, setRoute] = useState<ImageRoute>('output');
  const [busy, setBusy] = useState<'loading' | 'saving' | null>('loading');
  const [error, setError] = useState('');
  const [savedInput, setSavedInput] = useState(false);
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<string>();
  const loaded = useRef<ImageSettings | null>(null);
  const epoch = useRef(0);
  const writing = useRef(false);
  const { lookup, read, reset } = useInputModels(api);

  const load = useCallback(async () => {
    if (writing.current) return;
    const current = ++epoch.current;
    setBusy('loading');
    setError('');
    setExpanded(undefined);
    reset();
    try {
      const data = await api.read();
      if (!validSnapshot(data)) throw new Error('client.imageGeneration.load');
      if (epoch.current !== current) return;
      loaded.current = data;
      setSnapshot(data);
      if (data.inputSelection === undefined) setRoute('output');
    } catch {
      if (epoch.current === current) setError('client.imageGeneration.load');
    } finally {
      if (epoch.current === current) setBusy(null);
    }
  }, [api, reset]);

  useEffect(() => {
    setSnapshot(null);
    setRoute('output');
    setQuery('');
    setSavedInput(false);
    void load();
    return () => { epoch.current++; writing.current = false; reset(); };
  }, [load, reset]);

  const input = route === 'input';
  const selection = selectionFor(snapshot, route);
  const inputRows = useMemo(() => snapshot ? imageChoices(snapshot, 'input', privacy) : [], [snapshot, privacy]);
  const outputRows = useMemo(() => snapshot ? imageChoices(snapshot, 'output', privacy) : [], [snapshot, privacy]);
  const rows = input ? inputRows : outputRows;
  // Searching narrows model options, but the account header still reflects the saved choice.
  const selectedKey = available(selection, rows) ? accountKey(selection) : undefined;
  const choices = visibleRows(rows, query, accountKey(selectionFor(loaded.current, route)));
  const unavailable = input ? 'client.imageGeneration.inputUnavailable' : 'client.imageGeneration.unavailable';
  const staleModel = selection?.kind === 'officialModel' && lookup?.id === selection.id
    && lookup.status === 'ready' && !lookup.models.includes(selection.model);
  const warning = snapshot && (!selectedKey || staleModel) ? unavailable : '';

  const choose = async (next: ImageSelection) => {
    if (!snapshot || busy || writing.current || sameSelection(selection, next)) return;
    if (!validSelection(next) || !available(next, rows)) return;
    if (next.kind === 'officialModel'
      && (!input || lookup?.id !== next.id || !lookup.models.includes(next.model))) return;
    writing.current = true;
    const current = ++epoch.current;
    setBusy('saving');
    setError('');
    try {
      const saved = await (input ? api.writeInput(next) : api.write(next));
      if (!validSelection(saved) || !sameSelection(saved, next)) throw new Error('client.imageGeneration.save');
      if (epoch.current !== current) return;
      setSnapshot({ ...snapshot, [input ? 'inputSelection' : 'selection']: saved });
      if (input) setSavedInput(true);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : reason;
      if (epoch.current === current) setError(message === unavailable ? unavailable : 'client.imageGeneration.save');
    } finally {
      if (epoch.current === current) { writing.current = false; setBusy(null); }
    }
  };

  const switchRoute = (next: ImageRoute) => {
    if (busy || route === next || (next === 'input' && snapshot?.inputSelection === undefined)) return;
    setRoute(next);
    setError('');
    setQuery('');
    setExpanded(undefined);
    reset();
  };
  const toggle = (row: ImageChoice) => {
    const open = expanded !== row.key;
    setExpanded(open ? row.key : undefined);
    reset();
    if (open && !row.provider && input) void read(row.id);
  };
  const search = (value: string) => { setQuery(value); setExpanded(undefined); reset(); };
  const inputPinned = snapshot?.inputSelection && snapshot.inputSelection.kind !== 'chat'
    && available(snapshot.inputSelection, inputRows);
  return { snapshot, selection, selectedKey, choices, count: rows.length, query, search, busy, choose, load,
    error: error || warning, route, input, switchRoute, expanded, toggle, lookup, read, savedInput, inputPinned };
}
export type ImageAccountState = ReturnType<typeof useImageAccounts>;

export function rowDetails(state: ImageAccountState, row: ImageChoice) {
  const active = state.selectedKey === row.key;
  const expanded = state.expanded === row.key;
  const lookup = !row.provider && state.lookup?.id === row.id ? state.lookup : undefined;
  const models = row.provider ? row.models : lookup?.models ?? [];
  const selected = active && state.selection && 'model' in state.selection ? state.selection.model : undefined;
  return { active, expanded, models, selected, loading: lookup?.status === 'loading',
    failed: lookup?.status === 'error', empty: lookup?.status === 'ready' && !models.length };
}

export function imageNotice(state: ImageAccountState, textOnly?: boolean) {
  if (state.snapshot?.toolDisabled && !state.input) return 'client.imageGeneration.disabled';
  if (state.snapshot && state.snapshot.inputSelection === undefined) return 'client.imageGeneration.legacy';
  if (state.input && state.savedInput && !state.error) return 'client.imageGeneration.reconnect';
  if (!state.input && textOnly && state.snapshot && !state.inputPinned) return 'client.imageGeneration.textOnly';
}
