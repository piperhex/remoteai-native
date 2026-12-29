import { useEffect, useReducer, useState } from 'react';
import { screenPowerAction, screenPowerError, supportsScreenControl } from './screenControl';
import type { ReadScreenPower, ScreenPowerDevice, ScreenPowerReading } from './screenControl';
import { subscribeScreenPower } from './screenPowerUpdates';

const REQUEST_TIMEOUT_MS = 6_000;

/** Refresh only the visible device's action and never infer a state after a failed read. */
export function useScreenPowerStatus(device: ScreenPowerDevice, open: boolean, read: ReadScreenPower) {
  const { deviceId } = device;
  const enabled = open && device.online && supportsScreenControl(device)
    && device.capabilities?.includes('screen-power-status');
  const [observed, setObserved] = useState<{ deviceId: string; reading: ScreenPowerReading }>();
  const [revision, refreshStatus] = useReducer((value: number) => value + 1, 0);

  useEffect(() => {
    setObserved(undefined);
    if (!enabled) return;
    const request = new AbortController();
    let stopped = false;
    let attempted = false;
    const timeout = setTimeout(() => {
      request.abort();
      if (!stopped) setObserved({ deviceId, reading: 'client.deviceScreen.failed' });
    }, REQUEST_TIMEOUT_MS);
    function receive(reading: ScreenPowerReading) {
      clearTimeout(timeout);
      request.abort();
      if (!stopped) setObserved({ deviceId, reading });
    }
    const stop = subscribeScreenPower(deviceId, receive, () => {
      if (attempted || stopped || request.signal.aborted) return;
      attempted = true;
      void read(deviceId, request.signal).then(reading => {
        if (!request.signal.aborted) receive(reading);
      }).catch(error => {
        if (!request.signal.aborted) receive(screenPowerError(error));
      });
    });
    return () => {
      stopped = true;
      stop();
      clearTimeout(timeout);
      request.abort();
    };
  }, [deviceId, enabled, read, revision]);

  const reading = enabled && observed?.deviceId === deviceId ? observed.reading : undefined;
  return { ...screenPowerAction(device, reading), refreshStatus };
}
