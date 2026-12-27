import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import { useEffect, useState } from 'react';
import { useFonts } from 'expo-font';
import { Ionicons } from '@expo/vector-icons';
import { Linking, View, useWindowDimensions } from 'react-native';
import { activateSession, beginLogin } from '../src/api/sessionStore';
import { clearNativeMailCache, mailboxOwner } from '../src/mailbox/localCache';
import { downloadManager } from '../src/downloads/manager';
import { mailAttachmentFilename } from '../vendor/shared/mailbox/attachmentName';
import { setLanguage } from '../src/i18n/preference';
import { setThemeMode } from '../src/theme/preference';
import { NoteClipboard } from '../src/notes/NativeEditor';
import { LoungeMessagePopover } from '../src/lounge/LoungeMessagePopover';
import { useLoungeColor } from '../src/lounge/theme';
import { messageMenuActions } from '../vendor/shared/lounge/messageMenuActions';
import App from '../App';

const fetchLocal = global.fetch;
const openUrl = Linking.openURL;
Linking.openURL = url => url === 'https://accounts.google.com/o/oauth2/v2/auth?client_id=mailbox-fixture'
  ? Promise.resolve() : openUrl.call(Linking, url);
global.fetch = (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!url.startsWith('http://127.0.0.1:18427/')) return Promise.reject(new Error('Fixture is offline'));
  return fetchLocal(input, init);
};

async function prepare() {
  const response = await fetch('http://127.0.0.1:18427/fixture/config');
  const config = await response.json() as { theme: 'light' | 'dark'; recordMailLinks?: boolean; keepMailboxCache?: boolean;
    recordMailFiles?: boolean; email?: string; shortMenu?: boolean };
  if (config.recordMailFiles) {
    const started = Date.now(), reported = new Set<string>();
    downloadManager.subscribe(() => {
      for (const task of downloadManager.snapshot()) {
        if (!task.mail || task.createdAt < started || task.status !== 'completed' || reported.has(task.id)) continue;
        reported.add(task.id);
        void downloadManager.readCompletedFile(task).then(data => fetchLocal('http://127.0.0.1:18427/fixture/mail-file', {
          method: 'POST', body: JSON.stringify({ data, name: task.name, owner: task.source.owner,
            longName: mailAttachmentFilename('测试附件'.repeat(30) + '.spreadsheet') }),
        }));
      }
    });
  }
  if (config.recordMailLinks) {
    Linking.openURL = async url => {
      await fetchLocal('http://127.0.0.1:18427/fixture/mail-link', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }),
      });
    };
  }
  const email = config.email ?? 'discovery@example.test';
  const fixtureSession = {
    baseUrl: 'http://127.0.0.1:18427', email,
    accessToken: 'fixture-access', refreshToken: 'fixture-refresh',
    profile: { id: 'discovery', email, role: 'user' },
  };
  if (!config.keepMailboxCache) await clearNativeMailCache(fixtureSession);
  await Promise.all([setLanguage('zh'), setThemeMode(config.theme), activateSession(fixtureSession, beginLogin())]);
  if (config.shortMenu) return 'menu' as const;
  if (config.recordMailFiles && !config.keepMailboxCache) {
    await downloadManager.initialize();
    for (const task of downloadManager.snapshot()) {
      if (task.mail?.owner === mailboxOwner(fixtureSession)) await downloadManager.delete(task.id);
    }
  }
}

// Exercise a keyboard-sized viewport without changing the device display or operating on a real user.
function ShortMessageMenu() {
  const { width, height } = useWindowDimensions();
  const color = useLoungeColor();
  const [open, setOpen] = useState(true);
  const close = () => setOpen(false);
  const actions = messageMenuActions({ direct: close, block: close, profile: close, reference: true });
  const viewport = { x: 0, y: height / 2 - 67, width, height: 134 };
  const anchor = { x: width / 2, y: viewport.y - 40, width: 0, height: 40 };
  return <View style={{ flex: 1, backgroundColor: color('#f5f7f8', 'canvas') }}>
    {open && <LoungeMessagePopover history={false} viewport={viewport} anchor={anchor} actions={actions}
      select={close} close={close} />}
  </View>;
}

// Verify copied note content with the local peer without changing the device's clipboard.
async function copyNote(text: string) {
  const response = await fetchLocal('http://127.0.0.1:18427/fixture/note-clipboard', { method: 'POST', body: text });
  return response.ok;
}

// Exercise production routing and every real Discover page without accessing a user's account.
function DiscoveryBackFixture() {
  const [ready, setReady] = useState<'menu' | 'app'>();
  const [fonts] = useFonts(Ionicons.font);
  useEffect(() => {
    void prepare().then(mode => setReady(mode ?? 'app'));
  }, []);
  if (!fonts || !ready) return null;
  if (ready === 'menu') return <ShortMessageMenu />;
  return <NoteClipboard.Provider value={copyNote}><App /></NoteClipboard.Provider>;
}

registerRootComponent(DiscoveryBackFixture);
