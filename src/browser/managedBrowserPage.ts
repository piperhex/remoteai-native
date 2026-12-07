import { useRef } from 'react';
import { Platform } from 'react-native';
import type { BrowserAgentProfile, BrowserDeviceEnvironment } from './browserAgentProfiles';

export function pageEnvironmentScript(device?: BrowserDeviceEnvironment, language?: string) {
  if (!device && !language) return '';
  const values = { platform: device?.platform, language, languages: language ? [language] : undefined,
    hardwareConcurrency: device?.hardwareConcurrency };
  return `(function () {
    var values = ${JSON.stringify(values)};
    Object.keys(values).forEach(function (key) {
      try { Object.defineProperty(navigator, key, { configurable:true, get:function () { return values[key]; } }); }
      catch (_) {}
    });
  })(); true;`;
}

export function useManagedBrowserPage(profile: BrowserAgentProfile | undefined, options: {
  scope?: string; private: boolean; certificate?: string; source: { uri: string }; currentUrl: string;
}) {
  const env = profile?.environment;
  const temporary = options.private || env?.storage === 'temporary';
  const isolate = env?.storage === 'isolated' || env?.storage === 'temporary' || !!env?.proxy;
  const store = isolate && profile ? JSON.stringify([JSON.stringify([options.scope, profile.id, options.private,
    options.certificate]), temporary, Platform.OS === 'ios' ? env?.proxy || '' : '']) : undefined;
  const key = JSON.stringify([options.certificate, store, profile?.id, env]);
  const withLanguage = (uri: string) => (env?.language
    ? { uri, headers: { 'Accept-Language': env.language } } : { uri });
  const ref = useRef({ key, source: options.source, request: withLanguage(options.source.uri) });
  if (options.source !== ref.current.source || key !== ref.current.key) {
    const uri = options.source !== ref.current.source ? options.source.uri : options.currentUrl || options.source.uri;
    ref.current = { key, source: options.source, request: withLanguage(uri) };
  }
  return { store, key, temporary, source: ref.current.request };
}
