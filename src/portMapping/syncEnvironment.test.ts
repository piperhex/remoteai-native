import { expect, it, vi } from 'vitest';
import { nativeMappingEnvironment } from './syncEnvironment';
import { watchMappingRecovery } from '../../vendor/shared/port-mapping/syncEnvironment';

const app = vi.hoisted(() => ({ currentState: 'active', listener: () => {}, remove: vi.fn() }));
vi.mock('react-native', () => ({ AppState: {
  get currentState() { return app.currentState; },
  addEventListener: (_event: string, listener: () => void) => {
    app.listener = listener; return { remove: app.remove };
  },
} }));

it('signals recovery only on resume and never schedules a background pull', () => {
  vi.useFakeTimers();
  const refresh = vi.fn();
  const stop = watchMappingRecovery(nativeMappingEnvironment, refresh);
  app.currentState = 'background'; app.listener();
  vi.advanceTimersByTime(60_000); expect(refresh).not.toHaveBeenCalled();
  vi.advanceTimersByTime(600_000); expect(refresh).not.toHaveBeenCalled();
  app.currentState = 'active'; app.listener(); expect(refresh).toHaveBeenCalledOnce();
  stop(); expect(app.remove).toHaveBeenCalledOnce();
  vi.useRealTimers();
});
