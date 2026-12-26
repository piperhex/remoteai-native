import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { DEFAULT_FONT_SIZE, useGlobalFontSize } from '../../appearance/fontSize';
import { getInterfaceLanguage, subscribeInterfaceLanguage } from '../../localization/interfaceLanguage';
import { useFrameStartup } from '../useFrameStartup';
import { maxPresentationBytes } from './format';
import { PresentationChannel } from './presentationChannel';
import type { PresentationEvent } from './presentationProtocol';
import type { OfficeFrameLoader } from './OfficePreview';

interface FrameProps {
  name: string;
  file: Blob | null;
  loadFrame: OfficeFrameLoader;
  fontScale?: number;
  initialSlide?: number;
  active: boolean;
}

function frameSettings(frame: HTMLIFrameElement, fontScale: number) {
  const root = document.documentElement;
  const style = getComputedStyle(frame);
  const dark = root.dataset.theme === 'dark' || root.dataset.themeMode === 'dark' || root.classList.contains('dark');
  const language = getInterfaceLanguage();
  return {
    dark, language: language === 'zh' ? 'zh-CN' : language, fontScale,
    muted: style.getPropertyValue('--pf-muted').trim() || (dark ? '#aeb9bb' : '#657572'),
    accent: style.getPropertyValue('--pf-accent').trim() || (dark ? '#65d4b9' : '#087f65'),
  };
}

function useSettings(channel: React.MutableRefObject<PresentationChannel | undefined>, props: FrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const globalSize = useGlobalFontSize();
  const fontScale = props.fontScale ?? globalSize / DEFAULT_FONT_SIZE;
  const language = useSyncExternalStore(subscribeInterfaceLanguage, getInterfaceLanguage);
  useEffect(() => {
    const sync = () => {
      if (!frame.current) return;
      channel.current?.send({ type: 'settings', settings: frameSettings(frame.current, fontScale) });
    };
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme',
      'data-theme-mode'] });
    sync();
    return () => observer.disconnect();
  }, [channel, language, props.active, fontScale]);
  return { frame, fontScale };
}

export function usePresentationFrame(props: FrameProps, receive: (event: PresentationEvent) => void) {
  const channel = useRef<PresentationChannel>();
  const { frame, fontScale } = useSettings(channel, props);
  // A cold editor load also transfers the bundled runtime into a Native WebView.
  const { phase, waitForReply, ready, retry } = useFrameStartup(45_000);
  const [attempt, setAttempt] = useState(0);
  const [html, setHtml] = useState('');
  const [failed, setFailed] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const latest = useRef({ props, receive });
  latest.current = { props, receive };

  useLayoutEffect(() => {
    let current = true;
    void latest.current.props.loadFrame('presentation')
      .then(source => { if (current) setHtml(source); })
      .catch(() => { if (current) setFailed(true); });
    return () => {
      current = false;
      channel.current?.close();
      channel.current = undefined;
    };
  }, [attempt]);

  async function connect() {
    if (!frame.current || channel.current) return;
    const target = frame.current;
    const session = new PresentationChannel(event => {
      if (!target.isConnected || channel.current !== session) return;
      if (event.type === 'opening') return ready();
      if (event.type === 'failed') return setInvalid(true);
      latest.current.receive(event);
    });
    channel.current = session;
    try {
      if (props.file && (!props.file.size || props.file.size > maxPresentationBytes)) throw new Error('Invalid size');
      const file = props.file ? await props.file.arrayBuffer() : null;
      if (channel.current !== session) return;
      waitForReply();
      session.open(target, { type: 'open-presentation', file, name: props.name, slide: props.initialSlide ?? 1,
        settings: frameSettings(target, fontScale) });
    } catch {
      if (channel.current === session) setInvalid(true);
    }
  }

  const restart = () => {
    setHtml('');
    setFailed(false);
    setAttempt(value => value + 1);
    retry();
  };
  return { frame, html, channel, connect, restart, invalid, failed: failed || phase === 'failed' };
}
