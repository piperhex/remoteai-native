import { useEffect, useLayoutEffect, useRef } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { BackHandler, Pressable, Text, TextInput, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useViewActive } from '../../vendor/shared/RetainedView';
import { textKey, type ExplorerEntry } from '../../vendor/shared/project-explorer/model';
import { fileCaption, fileDetails, fileOptionGroups, mobileFileShortcuts, splitVolume, useMobileFiles }
  from '../../vendor/shared/project-explorer/useMobileFiles';
import type { DiscoveryFilesProps } from '../../vendor/shared/project-explorer/useMobileFileActions';
import { ContextPressable } from '../components/ContextPressable';
import { FileEntryActions, useEntryActions } from './FileEntryActions';
import { IndicatorScrollView } from '../components/IndicatorScrollView';
import { ChatDevices } from '../chat/ChatDevices';
import { ProjectBrowser } from '../chat/ProjectBrowser';
import { displayError, displayText, t, useLanguage, getLocale } from '../i18n';
import { useThemeColor } from '../theme/store';
import type { RemoteDevice } from '../types';
import { useFilesStyles } from './filesStyles';

type Browser = ReturnType<typeof useMobileFiles>;

const shortcutIcons = {
  home: 'home-outline', desktop: 'desktop-outline', documents: 'document-text-outline',
  pictures: 'image-outline', videos: 'film-outline',
} as const;

function IconButton({ label, icon, press, disabled }: {
  label: string; icon: keyof typeof Ionicons.glyphMap; press: () => void; disabled?: boolean;
}) {
  const styles = useFilesStyles();
  const color = useThemeColor();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={press} disabled={disabled}
    style={({ pressed }) => [styles.button, (disabled || pressed) && styles.pressed]}>
    <Ionicons name={icon} size={21} color={color('#38423d', 'ink')} />
  </Pressable>;
}

function FileOptions({ browser }: { browser: Browser }) {
  const styles = useFilesStyles();
  return <View style={styles.overlay} accessibilityViewIsModal>
    <Pressable accessibilityRole="button" accessibilityLabel={t(textKey('cancel'))}
      style={styles.scrim} onPress={browser.closePanel} />
    <View pointerEvents="box-none" style={styles.menu}><View style={styles.card}>
      <IndicatorScrollView label={t(textKey('sort'))} thumbColor={styles.meta.color}>
        {fileOptionGroups.map((group, i) => <View key={group[0]} style={i > 0 && styles.divider}>
          {group.map(option => {
            const checked = option === browser.layout || option === browser.sort || option === browser.order;
            return <Pressable key={option} accessibilityRole="radio" accessibilityState={{ checked }}
              onPress={() => browser.chooseOption(option)}
              style={({ pressed }) => [styles.option, pressed && styles.pressed]}>
              <Text style={[styles.name, checked && styles.checked]}>{t(textKey(option))}</Text>
              {checked && <Ionicons name="checkmark" size={18} color={styles.checked.color} />}
            </Pressable>;
          })}
        </View>)}
      </IndicatorScrollView>
    </View></View>
  </View>;
}

function FileEntries({ browser, ready, actions }: {
  browser: Browser; ready: boolean; actions: ReturnType<typeof useEntryActions>;
}) {
  const styles = useFilesStyles();
  const color = useThemeColor();
  const grid = browser.layout === 'tiles';
  const root = !browser.directory;
  const locale = getLocale();
  const menuOpen = useRef(false);
  useLayoutEffect(() => { menuOpen.current = !!actions.entry || !!actions.prompt; }, [actions.entry, actions.prompt]);
  const menu = (entry: ExplorerEntry) => {
    if (actions.busy || !ready) return;
    menuOpen.current = true;
    actions.showEntry(entry);
  };
  return <IndicatorScrollView label={t('client.projectBrowser.browseFiles')} thumbColor={styles.meta.color}>
    {browser.status && <Text accessibilityLiveRegion="polite" style={styles.status}>{t(browser.status)}</Text>}
    {ready && <View style={grid && styles.grid}>{browser.entries.map(entry => {
      const icon = root ? 'server-outline' : entry.directory ? 'folder' : 'document-text-outline';
      const tint = !root && entry.directory ? color('#dca62f', 'warning') : color('#4488ba', 'info');
      return <View key={entry.path} style={[styles.entry, grid && styles.tileEntry]}>
        <ContextPressable title={entry.name} select={() => { if (!menuOpen.current) browser.open(entry); }}
        openMenu={() => menu(entry)}
        style={({ pressed }) => [styles.row, grid && styles.tile, pressed && styles.pressed]}>
        <Ionicons name={icon} size={30} color={tint} />
        <View style={grid ? styles.tileLabels : styles.labels}>
          <Text style={[styles.name, grid && styles.center]}>{entry.name}</Text>
          {!root && <Text style={[styles.meta, grid && styles.center]}>{fileCaption(entry, locale, t)}</Text>}
        </View>
        </ContextPressable>
        <View style={grid && styles.tileMore}><IconButton label={t('client.desktopGuiErrors.message',
          { value1: t('client.projectBrowser.fileActions'), value2: entry.name })} icon="ellipsis-horizontal"
          press={() => menu(entry)} /></View>
      </View>;
    })}</View>}
    {browser.truncated && <Text style={styles.status}>{t(textKey('truncated'))}</Text>}
  </IndicatorScrollView>;
}

export function FilesPage(props: DiscoveryFilesProps<RemoteDevice>) {
  useLanguage();
  const active = useViewActive();
  const styles = useFilesStyles();
  const browser = useMobileFiles(props);
  const actions = useEntryActions(browser, props);
  const selected = browser.file ?? (browser.directory ? { name: browser.directory,
    path: browser.directory, directory: true } : undefined);
  const computer = t('client.settings.chooseAComputer');
  const backLabel = browser.file || browser.panel || browser.searching ? t(textKey('back'))
    : browser.directory ? t(textKey('up')) : t('client.discovery.back');
  const [volume, tail] = splitVolume(browser.directory);
  useEffect(() => {
    if (!active || actions.presentation) return;
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      if (actions.prompt) actions.cancel();
      else if (actions.entry) actions.close();
      else browser.back();
      return true;
    });
    return () => handler.remove();
  }, [active, browser.back, actions]);
  return <GestureHandlerRootView style={[styles.page, !active && styles.hidden]}>
    <View style={styles.header}><View style={styles.side}>
      <Pressable accessibilityRole="button" accessibilityLabel={computer} onPress={() => browser.setPanel('devices')}
        style={({ pressed }) => [styles.computer, pressed && styles.pressed]}>
        <Ionicons name="desktop-outline" size={17} color={styles.name.color} />
        <Text numberOfLines={1} style={styles.computerText}>{props.device?.name || computer}</Text>
        <Ionicons name="chevron-down" size={14} color={styles.name.color} />
      </Pressable>
    </View>
      {browser.file && <Text accessibilityRole="header" style={styles.title}>{t(textKey('details'))}</Text>}
      <View style={styles.tools}>
        {browser.file && actions.canPreview(browser.file) && <IconButton label={t(actions.previewLabel(browser.file))}
          icon="eye-outline" press={() => actions.preview(browser.file!)} />}
        {!browser.file && <>
        <IconButton label={t(textKey('search'))} icon="search-outline"
          press={browser.toggleSearch} />
        <IconButton label={t(textKey('sort'))} icon="options-outline" press={() => browser.setPanel('options')} />
      </>}</View>
    </View>
    <View style={styles.shortcuts}>
      {mobileFileShortcuts.map(({ key, label }) => <IconButton key={key} label={t(label)} icon={shortcutIcons[key]}
        disabled={!props.ready || !browser.shortcuts?.[key]} press={() => browser.openShortcut(key)} />)}
    </View>
    <View style={styles.location}>
      <IconButton label={backLabel} icon="chevron-back" press={browser.back} />
      <View style={styles.path} accessible accessibilityLabel={browser.directory || t(textKey('computer'))}>
        {!!volume && <Text numberOfLines={1} style={styles.hint}>{volume}</Text>}
        <Text numberOfLines={1} ellipsizeMode="head" style={[styles.hint, styles.tail]}>
          {tail || (!volume && t(textKey('computer')))}</Text>
      </View>
      {!browser.file && <IconButton label={t(textKey('refresh'))} icon="refresh-outline"
        press={browser.refresh} disabled={!props.ready} />}
      {selected && <IconButton label={t('client.projectBrowser.fileActions')} icon="ellipsis-horizontal"
        press={() => actions.showEntry(selected)} disabled={!props.ready} />}
    </View>
    {browser.file ? <IndicatorScrollView label={t(textKey('details'))} thumbColor={styles.meta.color}>
      {fileDetails(browser.file, getLocale(), t).map(([label, value]) => <View key={label} style={styles.detail}>
        <Text style={styles.meta}>{label}</Text><Text selectable style={styles.name}>{value}</Text></View>)}
    </IndicatorScrollView> : <>
      {browser.searching && <TextInput autoFocus value={browser.query} onChangeText={browser.setQuery}
        style={styles.search}
        accessibilityLabel={t(textKey('search'))} placeholder={t(textKey('search'))}
        placeholderTextColor={styles.meta.color} />}
      <View style={styles.list}><FileEntries key={browser.directory} browser={browser} ready={props.ready}
        actions={actions} /></View>
    </>}
    {!actions.entry && !actions.prompt && !!(actions.error || actions.message) && <Text style={styles.feedback}
      accessibilityLiveRegion="polite">{actions.error ? displayError(actions.error) : displayText(actions.message)}</Text>}
    {(actions.entry || actions.prompt) && <FileEntryActions key={actions.prompt?.action ?? 'menu'}
      actions={actions} ready={props.ready} />}
    {browser.panel === 'options' && <FileOptions browser={browser} />}
    {active && browser.panel === 'devices' && <ChatDevices devices={props.devices} requireOnline onClose={browser.closePanel}
      choose={id => { browser.closePanel(); props.chooseDevice(id); }} />}
    {actions.presentation && <ProjectBrowser active={active} connected={props.ready}
      client={actions.presentation.client} cwd={actions.presentation.cwd}
      initialPresentation={actions.presentation.path}
      host={actions.presentationHost} onClose={actions.closePresentation} />}
  </GestureHandlerRootView>;
}
