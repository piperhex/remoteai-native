import type { ImageSelection, ImageSettings, ImageSettingsApi } from '../imageAccounts';

/** The simulated desktop answers transport requests synchronously, with one store per computer. */
export function imageSettingsStore(count = 3, unavailable = false) {
  const accounts = Array.from({ length: count }, (_, index) => ({
    id: (index + 1).toString(16).padStart(24, '0'),
    email: ['studio@example.com', 'design@example.com', 'art@example.com'][index] ?? `team${index + 1}@example.com`,
    plan: ['Plus', 'Pro', 'Business'][index % 3],
  }));
  const providers = count ? [{ id: 'creative', name: 'Creative API',
    models: ['vision-pro', 'image-v2', 'image-v3'], imageInputModels: ['vision-pro'] }] : [];
  let selection: ImageSelection = unavailable ? { kind: 'account', id: 'missing' } : { kind: 'chat' };
  let inputSelection: ImageSelection = { kind: 'chat' };
  return {
    read: (): ImageSettings => ({ selection, accounts, inputSelection, inputAccounts: accounts, providers,
      toolDisabled: unavailable }),
    inputModels: (id: string) => accounts.some(account => account.id === id) ? ['vision-standard', 'vision-fast'] : [],
    writeInput: (next: ImageSelection) => {
      inputSelection = next;
      return next;
    },
    write: (next: ImageSelection) => {
      if (next.kind === 'account' && !accounts.some(account => account.id === next.id)) {
        throw new Error('client.imageGeneration.unavailable');
      }
      selection = next;
      return next;
    },
  };
}

/** Async adapter for the application settings views. */
export function imageSettingsFixture(count = 3, unavailable = false): ImageSettingsApi {
  const store = imageSettingsStore(count, unavailable);
  return {
    read: async () => store.read(),
    inputModels: async id => store.inputModels(id),
    writeInput: async next => store.writeInput(next),
    write: async next => store.write(next),
  };
}
