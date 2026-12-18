import { maskAccountEmail } from '../accounts/privacy';

export type ImageRoute = 'input' | 'output';
export type ImageSelection = { kind: 'chat' } | { kind: 'account'; id: string }
  | { kind: 'provider' | 'officialModel'; id: string; model: string };
interface ImageAccount { id: string; email: string; plan: string }
interface ImageProvider { id: string; name: string; models: string[]; imageInputModels: string[] }

export interface ImageSettings {
  /** null means the saved value needs repair. Missing inputSelection identifies an output-only host. */
  selection: ImageSelection | null;
  accounts: ImageAccount[];
  toolDisabled: boolean;
  inputSelection?: ImageSelection | null;
  inputAccounts?: ImageAccount[];
  providers?: ImageProvider[];
}

export interface ImageSettingsApi {
  read: () => Promise<ImageSettings>;
  write: (selection: ImageSelection) => Promise<ImageSelection>;
  writeInput: (selection: ImageSelection) => Promise<ImageSelection>;
  inputModels: (id: string) => Promise<string[]>;
}

export interface ImageChoice {
  key: string;
  id: string;
  title: string;
  plan: string;
  provider: boolean;
  models: string[];
}

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.trim() === value;
}

export function validModels(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(nonempty);
}

export function validSelection(value?: ImageSelection | null): value is ImageSelection {
  if (!value) return false;
  if (value.kind === 'chat') return true;
  if (!nonempty(value.id)) return false;
  if (value.kind === 'account') return !('model' in value);
  return (value.kind === 'provider' || value.kind === 'officialModel') && nonempty(value.model);
}

function validAccounts(accounts?: ImageAccount[]) {
  return Array.isArray(accounts) && accounts.every(account => nonempty(account?.id)
    && typeof account.email === 'string' && typeof account.plan === 'string');
}

function validProvider(provider: ImageProvider) {
  return nonempty(provider?.id) && nonempty(provider.name)
    && validModels(provider.models) && validModels(provider.imageInputModels);
}

export function validSnapshot(snapshot: ImageSettings | null) {
  if (!snapshot || !validAccounts(snapshot.accounts) || typeof snapshot.toolDisabled !== 'boolean') return false;
  if (snapshot.selection !== null && (!validSelection(snapshot.selection)
    || snapshot.selection.kind === 'officialModel')) return false;
  if (snapshot.inputSelection === undefined) return !snapshot.providers && !snapshot.inputAccounts;
  return (snapshot.inputSelection === null || validSelection(snapshot.inputSelection))
    && validAccounts(snapshot.inputAccounts) && Array.isArray(snapshot.providers)
    && snapshot.providers.every(validProvider);
}

export function accountKey(selection?: ImageSelection | null) {
  if (!selection || selection.kind === 'chat') return selection?.kind;
  const kind = selection.kind === 'provider' ? 'provider' : 'account';
  return kind + ':' + selection.id;
}

export function sameSelection(a: ImageSelection | null | undefined, b: ImageSelection) {
  if (a?.kind !== b.kind || accountKey(a) !== accountKey(b)) return false;
  return !('model' in b) || ('model' in a && b.model === a.model);
}

export function imageChoices(snapshot: ImageSettings, route: ImageRoute, privacy: boolean) {
  const input = route === 'input';
  const accounts = (input ? snapshot.inputAccounts : snapshot.accounts) ?? [];
  const choices: ImageChoice[] = [];
  for (const provider of snapshot.providers ?? []) {
    const models = input ? provider.imageInputModels : provider.models;
    if (!models.length) continue;
    const title = privacy && provider.name.includes('@') ? maskAccountEmail(provider.name) : provider.name;
    choices.push({ id: provider.id, key: 'provider:' + provider.id, title, plan: '', provider: true, models });
  }
  for (const account of accounts) {
    const title = privacy ? maskAccountEmail(account.email) : account.email;
    choices.push({ id: account.id, key: 'account:' + account.id, title, plan: account.plan,
      provider: false, models: [] });
  }
  return choices;
}

export function available(selection: ImageSelection | null | undefined, choices: ImageChoice[]) {
  if (!selection) return false;
  if (selection.kind === 'chat') return true;
  const choice = choices.find(row => row.key === accountKey(selection));
  return !!choice && (selection.kind !== 'provider' || choice.models.includes(selection.model));
}

export function chooseModel(row: ImageChoice, model?: string): ImageSelection {
  if (!row.provider && !model) return { kind: 'account', id: row.id };
  return { kind: row.provider ? 'provider' : 'officialModel', id: row.id, model: model ?? '' };
}
