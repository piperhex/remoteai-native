import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';
import { applicationId } from 'expo-application';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { useEffect, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { ChatPhotoEditor } from '../../src/chat/ChatPhotoEditor';
import { textMetrics } from '../../src/theme/text';
import { updateThemeMode, useThemeMode } from '../../src/theme/store';
import { setInterfaceLanguage } from '../../vendor/shared/localization/interfaceLanguage';

setInterfaceLanguage('zh');
updateThemeMode('light');

function Fixture() {
  const [source, setSource] = useState('');
  const [saved, setSaved] = useState('');
  const [savedSize, setSavedSize] = useState('');
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const theme = useThemeMode();
  useEffect(() => {
    const asset = Image.resolveAssetSource(require('./image-navigation-1.png'));
    const uri = asset.uri.includes(':') ? asset.uri : `android.resource://${applicationId}/drawable/${asset.uri}`;
    void manipulateAsync(uri, [], { base64: true, format: SaveFormat.PNG }).then(image => {
      if (!image.base64) throw new Error('Missing fixture asset');
      setSource(`data:image/png;base64,${image.base64}`);
    }).catch(reason => setError(String(reason)));
  }, []);
  return <GestureHandlerRootView style={{ flex: 1 }}><SafeAreaProvider>
    <SafeAreaView style={{ flex: 1, padding: 20, gap: 16 }}>
      <Text style={textMetrics(18, 28)}>Image annotation fixture</Text>
      {!!error && <Text style={textMetrics(14, 22)}>{error}</Text>}
      <Pressable accessibilityRole="button" accessibilityLabel="open-editor" disabled={!source}
        onPress={() => setOpen(true)} style={{ padding: 12 }}>
        <Text style={textMetrics(16, 24)}>Open editor</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="toggle-theme"
        onPress={() => updateThemeMode(theme === 'light' ? 'dark' : 'light')} style={{ padding: 12 }}>
        <Text style={textMetrics(16, 24)}>{theme}</Text>
      </Pressable>
      {!!saved && <View accessible accessibilityLabel="saved-image">
        <Image source={{ uri: saved }} style={{ width: 240, height: 200 }} resizeMode="contain" />
      </View>}
      {!!savedSize && <Text accessibilityLabel={`saved-size ${savedSize}`}
        style={textMetrics(14, 22)}>{savedSize}</Text>}
      {open && <ChatPhotoEditor photo={{ dataUrl: source }} mode="direct" save={url => {
        setSaved(url); Image.getSize(url, (width, height) => setSavedSize(`${width}x${height}`));
      }}
        close={() => setOpen(false)} />}
    </SafeAreaView>
  </SafeAreaProvider></GestureHandlerRootView>;
}

registerRootComponent(Fixture);
