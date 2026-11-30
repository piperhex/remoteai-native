import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import { useState } from 'react';
import { Pressable, Text } from 'react-native';
import { useFonts } from 'expo-font';
import { Ionicons } from '@expo/vector-icons';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { TerminalSession } from '../../src/chat/terminal/TerminalSession';
import { createGuiToolsClient } from '../../vendor/shared/remote-chat/guiTools';
import { setInterfaceLanguage } from '../../vendor/shared/localization/interfaceLanguage';
import { textMetrics } from '../../src/theme/text';

setInterfaceLanguage('zh');
const cwd = 'C:/工程资料';
const names = ['Remote AI.msi', 'LICENSE'];
const output = `\r\n文件 C:\\工程资料\\Remote AI.msi\r\n目录 C:\\工程资料\r\n文件 C:\\工程资料\\LICENSE\r\n`;
const bytes = [...new TextEncoder().encode(output)];
const request = async <T,>(input: object): Promise<T> => {
  const body = input as { operation: string; cursor: number; target: { path: string }; action: { type: string } };
  if (body.operation === 'guiTerminalRead') return { found: true, cursor: 1, truncated: false,
    events: body.cursor ? [] : [{ type: 'output', data: bytes }] } as T;
  if (body.operation === 'guiTerminalResize' || body.operation === 'guiTerminalWrite') return undefined as T;
  if (body.operation === 'guiFileAction') {
    const path = body.target.path.replace(/\\/g, '/');
    if (body.action.type !== 'metadata') throw new Error('Unexpected file action');
    return { saved: false, path, metadata: { path, name: path.split('/').at(-1),
      directory: path === cwd, size: 100 } } as T;
  }
  if (body.operation === 'projectFiles') return { directory: cwd, parent: null, truncated: false,
    entries: names.map(name => ({ name, path: `${cwd}/${name}`, directory: false })) } as T;
  throw new Error(`Unexpected fixture request: ${body.operation}`);
};
const client = createGuiToolsClient(request);
const session = { id: 'paths', cwd, shell: 'PowerShell' };
function Fixture() {
  const [ready] = useFonts(Ionicons.font);
  const [visible, setVisible] = useState(false);
  return <GestureHandlerRootView style={{ flex: 1 }}><SafeAreaProvider>
    <SafeAreaView style={{ flex: 1, padding: 20 }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Open terminal" onPress={() => setVisible(true)}>
        <Text style={textMetrics(18, 26)}>终端路径定位</Text>
      </Pressable>
      {ready && <TerminalSession client={client.terminal} session={session} visible={visible}
        deviceName="测试电脑" hide={() => setVisible(false)} />}
    </SafeAreaView>
  </SafeAreaProvider></GestureHandlerRootView>;
}
registerRootComponent(Fixture);
