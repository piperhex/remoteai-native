import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import { Ionicons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import { createElement, useEffect, useState } from 'react';
import { PixelRatio } from 'react-native';
import { activateSession, beginLogin } from '../src/api/sessionStore';
import { setLanguage } from '../src/i18n/preference';
import { setThemeMode } from '../src/theme/preference';
import App from '../App';

// Exercise the production router with an entirely offline transport. The app can restart
// without an ADB tunnel, and the only account it can see is this test's local identity.
const baseUrl = 'http://127.0.0.1:18427';
const profile = { id: 'discovery', email: 'discovery@example.test', role: 'user' };
const replies: Record<string, unknown> = {
  '/auth/me': profile,
  '/devices': { devices: [] }, '/devices/providers': { devices: [] },
  '/lounge/ticket': { ticket: 'fixture' }, '/sync/accounts/summary': { accounts: [] },
  '/api/v1/notes': { entries: [] },
};

global.fetch = async input => {
  const address = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!address.startsWith(baseUrl + '/')) throw new Error('Fixture is offline');
  const path = address.slice(baseUrl.length).split('?')[0];
  return new Response(JSON.stringify(replies[path] ?? {}), {
    headers: { 'Content-Type': 'application/json' },
  });
};

async function prepare() {
  await setLanguage('zh');
  await setThemeMode(PixelRatio.getFontScale() > 1.1 ? 'dark' : 'light');
  await activateSession({ baseUrl, email: profile.email, profile,
    accessToken: 'fixture-access', refreshToken: 'fixture-refresh' }, beginLogin());
}

function WorkbooksFixture() {
  const [ready, setReady] = useState(false);
  const [fonts, error] = useFonts(Ionicons.font);
  if (error) throw error;
  useEffect(() => {
    void prepare().then(() => setReady(true), reason => console.error('Workbook fixture failed', reason));
  }, []);
  return ready && fonts ? createElement(App) : null;
}

registerRootComponent(WorkbooksFixture);
