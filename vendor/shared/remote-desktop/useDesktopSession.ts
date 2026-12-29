import { useEffect, useMemo, useRef, useState } from 'react';
import { windowSession, type DisplayController, type WindowCapture } from './windowSession';
import type { ReceiverOptions } from './receiver';
import { DesktopDisplaySession } from './displaySession';
import { DesktopPointer } from './input';
import { DesktopRecovery, DESKTOP_OFFLINE_STATUS } from './recovery';
import { DesktopDirectRetry } from './directRetry';
import { DesktopDecoderRecovery } from './decoderRecovery';
import { changeDesktopDisplay, displaySettingsError } from './displayActions';
import { waitingForDesktopPermission } from './permissionWait';
import { sessionClipboard } from './sessionClipboard';
import { useDesktopSecurity } from './useDesktopSecurity';
import { useDesktopTakeover } from './useDesktopTakeover';
import { DEFAULT_SETTINGS, validateSettings, type DesktopCapabilities, type DesktopClient, type DesktopDisplay,
  type DesktopResolution, type DesktopSettings, type DesktopStats }
  from './protocol';

interface Options {
  client: DesktopClient;
  active: boolean;
  background?: boolean;
  capture?: WindowCapture;
  connected?: boolean;
  createPeer: (configuration: RTCConfiguration) => RTCPeerConnection;
  decoderVisible?: { readonly current: boolean };
}
export function useDesktopSession({ client, active, background = false, connected = true, createPeer, capture,
  decoderVisible }: Options) {
  const available = useRef(connected); available.current = connected;
  const takeover = useDesktopTakeover(client, active);
  const receiver = useRef<DisplayController>();
  const owner = useRef<DesktopDisplaySession>();
  const privacyRestore = useRef({ failed: false });
  const security = useDesktopSecurity(receiver, active);
  const settingsRef = useRef(DEFAULT_SETTINGS);
  const closing = useRef(Promise.resolve());
  const updating = useRef(false);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [displays, setDisplays] = useState<DesktopDisplay[]>([]);
  const [resolutions, setResolutions] = useState<DesktopResolution[]>([]);
  const [stream, setStream] = useState<MediaStream>();
  const [status, setStatus] = useState('正在连接桌面…');
  const [stats, setStats] = useState<DesktopStats>();
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [privacyScreen, setPrivacyScreen] = useState(false);
  const [muted, setMuted] = useState(capture?.initiallyMuted ?? false);
  const mutedRef = useRef(capture?.initiallyMuted ?? false);
  const [hasAudio, setHasAudio] = useState(false);
  const [capabilities, setCapabilities] = useState<DesktopCapabilities>({});
  const pointer = useMemo(() => new DesktopPointer(input => receiver.current?.input(input)), []);
  const recovery = useRef<DesktopRecovery>();
  const directRetry = useMemo(() => new DesktopDirectRetry(), [client, active, createPeer]);
  const decoder = useMemo(() => decoderVisible ? new DesktopDecoderRecovery(() => decoderVisible.current) : undefined,
    [client, active, createPeer, decoderVisible]);

  useEffect(() => {
    if (!active) return;
    privacyRestore.current = { failed: false };
    const controller = new DesktopRecovery(() => setAttempt(value => value + 1), setStatus, client.permissionStatus);
    controller.setAvailable(available.current);
    recovery.current = controller;
    return () => { recovery.current?.stop(); recovery.current = undefined; };
  }, [client, active, createPeer]);

  useEffect(() => { recovery.current?.setAvailable(connected); }, [connected]);

  useEffect(() => {
    setStream(undefined); setStats(undefined); setHasAudio(false); setCapabilities({}); setPrivacyScreen(false);
    setResolutions([]);
    security.receive();
    if (!active) return;
    if (!capture && !available.current) { recovery.current?.failed(DESKTOP_OFFLINE_STATUS); return; }
    const events: ReceiverOptions = { client: takeover.client,
      createPeer, directRetry, stream: setStream, status: setStatus,
      connected: () => recovery.current?.connected(),
      failed: message => {
        pointer.release();
        if (takeover.failed(message)) {
          recovery.current?.stop(); setStatus('client.remoteDesktop.connectionInUse'); return;
        }
        recovery.current?.failed(message);
      },
      stats: setStats, audio: setHasAudio, capabilities: setCapabilities, displays: value => {
        if (value.security) security.receive(value.security);
        setPrivacyScreen(value.privacyScreen === true);
        setDisplays((value.displays ?? []).filter(display => !capture || display.id === value.displayId));
        setResolutions(value.resolutions ?? []);
        settingsRef.current = { ...(receiver.current?.preferredSettings ?? settingsRef.current), displayId: value.displayId };
        setSettings(settingsRef.current);
      } };
    const session = capture ? windowSession(capture, events)
      : new DesktopDisplaySession(events, privacyRestore.current, decoder);
    owner.current = session instanceof DesktopDisplaySession ? session : undefined;
    session.mute(mutedRef.current);
    receiver.current = session;
    void closing.current.then(async () => {
      if (receiver.current !== session) return;
      try { await session.start(settingsRef.current); }
      catch (error) { if (receiver.current === session) events.status(displaySettingsError(error)); }
    });
    return () => {
      owner.current = undefined; pointer.release(); receiver.current = undefined; pointer.dispose();
      closing.current = session.stop();
    };
  }, [client, active, createPeer, pointer, attempt, directRetry, capture, decoder]);

  useEffect(() => {
    const session = receiver.current;
    if (!connected) return;
    void session?.setBackground(background).catch(error => {
      if (receiver.current === session) setStatus(displaySettingsError(error));
    });
  }, [background, connected, client, active, createPeer, attempt]);

  const update = async (next: DesktopSettings) => {
    if (updating.current) return;
    const current = receiver.current;
    if (!current) return;
    if (privacyScreen && next.displayId !== settingsRef.current.displayId) return;
    try {
      validateSettings(next); updating.current = true; setSaving(true);
      if (next.displayId !== settingsRef.current.displayId) {
        pointer.release();
      }
      await current.settings(next);
      if (receiver.current !== current) return;
      settingsRef.current = { ...(current.preferredSettings ?? next), displayId: current.displayId ?? next.displayId };
      setSettings(settingsRef.current);
    } catch (error) { setStatus(error instanceof Error ? error.message : '显示设置未能保存，请重试。'); }
    finally { updating.current = false; setSaving(false); }
  };
  const mute = (value: boolean) => {
    mutedRef.current = value; setMuted(value); receiver.current?.mute(value);
  };
  const displayAction = { receiver, updating, saving: setSaving, status: setStatus, release: () => pointer.release() };
  const togglePrivacy = () => changeDesktopDisplay({ ...displayAction,
    allowed: capabilities.privacyScreen === true && capabilities.control !== false,
    message: '正在切换隐私屏，请稍候。', run: current => current.privacy(!privacyScreen) });
  const resolution = { options: capabilities.resolution && capabilities.control !== false ? resolutions : [],
    change: (size: DesktopResolution) => changeDesktopDisplay({ ...displayAction,
      allowed: capabilities.resolution === true && capabilities.control !== false,
      message: '正在切换分辨率，请稍候。', run: current => current.resolution(size) }) };
  const clipboard = sessionClipboard(() => receiver.current, capabilities, security.clipboardSync);
  const retry = () => {
    if (!active || !available.current) return;
    recovery.current?.stop();
    recovery.current = new DesktopRecovery(() => setAttempt(value => value + 1), setStatus, client.permissionStatus);
    setAttempt(value => value + 1);
  };
  return { owner, stream, status, stats, settings, displays, update, saving, pointer, muted, mute, hasAudio, clipboard, capabilities,
    takeover: { pending: takeover.pending,
      confirm: () => { if (active && available.current && takeover.confirm()) retry(); },
      cancel: () => { takeover.cancel(); setStatus('client.remoteDesktop.connectionCancelled'); } },
    security, privacyScreen, togglePrivacy, resolution, frameRendered: () => receiver.current?.frameRendered(stream),
    waitingForPermission: waitingForDesktopPermission(status),
    input: (input: Parameters<DesktopDisplaySession['input']>[0]) => receiver.current?.input(input),
    inputFocus: async () => await receiver.current?.inputFocus() ?? null,
    watchInputFocus: (...args: Parameters<DesktopDisplaySession['watchInputFocus']>) =>
      receiver.current?.watchInputFocus?.(...args),
    retry: () => { takeover.cancel(); retry(); } };
}
