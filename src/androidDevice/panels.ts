import { createContext, useContext } from 'react';

export type DevicePanel = 'wifi' | 'required' | 'root';
export const DevicePanelContext = createContext<(panel: DevicePanel) => void>(() => {});
export const useDevicePanel = () => useContext(DevicePanelContext);
