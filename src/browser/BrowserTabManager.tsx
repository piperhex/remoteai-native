import { useMenuSelection, type SelectionReference } from '../../vendor/shared/browser/references/menuSelection';
import { useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Keyboard, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaView } from 'react-native-safe-area-context';
import { pageUrl } from '../../vendor/shared/provider-market/pageLink';
import { marketText } from '../../vendor/shared/provider-market/i18n';
import { useLanguage } from '../i18n';
import { useThemeColor } from '../theme/store';
import { createThemedStyles } from '../theme/styles';
import { textMetrics } from '../theme/text';
import type { NativeBrowserTab } from './browserTabs';
import { useBrowserBack } from './useBrowserNavigationGestures';
import { BrowserTabPreview } from './BrowserTabPreview';
import { useBrowserSafeAreaEdges } from './context';
import { SwipeableBrowserTab } from './SwipeableBrowserTab';
import { ContextPressable, type MenuPoint as TabMenuPoint } from '../components/ContextPressable';
import { BrowserTabMenu, newTabActions } from './BrowserTabMenu';

export function BrowserTabManager({ tabs, activeId, select, remove, add, close, closeAll, annotate, reference, selectionForTab }: {
  tabs: NativeBrowserTab[]; activeId: string; select: (id: string) => void; remove: (id: string) => void;
  selectionForTab: (id: string) => SelectionReference | undefined;
  reference?: (id: string) => void; annotate?: (id: string) => void;
  add: (incognito: boolean) => void; close: () => void; closeAll: () => void;
}) {
  const selection = useMenuSelection();
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState<'all' | 'new' | { id: string; x: number; y: number }>();
  const menuOpen = menu !== undefined;
  const plus = useRef<View>(null);
  const incognito = tabs.find(tab => tab.id === activeId)?.incognito;
  const content = useRef<View>(null);
  const contextPressed = useRef(false);
  const dismissMenu = () => { contextPressed.current = false; setMenu(undefined); };
  const openTabMenu = (id: string, point: TabMenuPoint) => {
    selection.open(selectionForTab(id));
    contextPressed.current = true;
    Keyboard.dismiss();
    content.current?.measure((_x, _y, _width, _height, left, top) => {
      setMenu({ id, x: point.x - left, y: point.y - top });
    });
  };
  const [toolbarHeight, setToolbarHeight] = useState(0);
  const styles = useTabStyles();
  const safeAreaEdges = useBrowserSafeAreaEdges();
  const color = useThemeColor();
  const text = marketText(useLanguage());
  const { width } = useWindowDimensions();
  useBrowserBack(true, () => { if (menuOpen) dismissMenu(); else close(); });
  const filtered = tabs.filter(tab => `${tab.title} ${tab.url}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const targetIndex = typeof menu === 'object' ? tabs.findIndex(tab => tab.id === menu.id) : -1;
  const target = tabs[targetIndex];
  const canReference = target && !target.resource && pageUrl(target.url);
  const right = targetIndex < 0 ? [] : tabs.slice(targetIndex + 1);
  return <SafeAreaView style={styles.page} edges={safeAreaEdges}>
    <GestureHandlerRootView style={styles.content}>
    <View ref={content} collapsable={false} style={styles.content}>
    <View style={styles.content} accessibilityElementsHidden={menuOpen}
      importantForAccessibility={menuOpen ? 'no-hide-descendants' : 'auto'}>
    <View style={styles.toolbar} onLayout={event => setToolbarHeight(event.nativeEvent.layout.height)}>
      <Pressable accessibilityRole="button" accessibilityLabel={text('market.browserReturnToPage')}
        style={styles.icon} onPress={close}><Ionicons name="chevron-back" size={24} color={color('#17211b', 'ink')} />
      </Pressable>
      <Text style={styles.heading}>{text('market.browserTabs')} ({tabs.length})</Text>
      <Pressable ref={plus} accessibilityRole="button" accessibilityLabel={text('market.browserNewTab')}
        accessibilityState={incognito ? { expanded: menu === 'new' } : undefined}
        style={styles.icon} onPress={() => {
          if (incognito) { Keyboard.dismiss(); setMenu('new'); } else add(false);
        }}><Ionicons name="add" size={26} color={color('#0b8065', 'accent')} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={text('market.moreActions')}
        accessibilityState={{ expanded: menu === 'all' }} style={styles.icon}
        onPress={() => { Keyboard.dismiss(); setMenu('all'); }}>
        <Ionicons name="ellipsis-vertical" size={22} color={color('#0b8065', 'accent')} />
      </Pressable>
    </View>
    <TextInput style={styles.search} value={query} onChangeText={setQuery} autoCorrect={false}
      accessibilityLabel={text('market.browserSearchTabs')} placeholder={text('market.browserSearchTabs')}
      placeholderTextColor={color('#718078', 'muted')} />
    <ScrollView contentContainerStyle={styles.grid} keyboardShouldPersistTaps="handled">
      {filtered.map(tab => {
        const title = tab.title || tab.url || text('market.browserNewTab');
        return <SwipeableBrowserTab key={tab.id} width={(width - 44) / 2} close={() => remove(tab.id)}
          select={() => { if (!contextPressed.current) select(tab.id); }}
          style={[styles.card, { width: (width - 44) / 2 },
          activeId === tab.id && styles.selected]}>
          {selectTab => <>
          <ContextPressable title={title} selected={activeId === tab.id} select={selectTab}
            openMenu={point => openTabMenu(tab.id, point)}>
            <View style={styles.cardHeader}><Text style={styles.title} numberOfLines={1}>{title}</Text></View>
            <View style={styles.preview}>{tab.preview ? <BrowserTabPreview uri={tab.preview} />
              : <Ionicons name="globe-outline" size={38} color={color('#718078', 'muted')} />}</View>
            <Text style={styles.url} numberOfLines={1}>{tab.url || text('market.browserNewTab')}</Text>
          </ContextPressable>
          <Pressable accessibilityRole="button" accessibilityLabel={text('market.browserCloseTab', { name: title })}
            style={[styles.icon, styles.cardClose]} onPress={() => remove(tab.id)}>
            <Ionicons name="close" size={20} color={color('#17211b', 'ink')} />
          </Pressable>
          </>}
        </SwipeableBrowserTab>;
      })}
      {!filtered.length && <Text style={styles.empty}>{text('market.browserNoMatchingTabs')}</Text>}
    </ScrollView>
    </View>
    {menu === 'new' && <BrowserTabMenu top={toolbarHeight} anchorButton={plus.current}
      dismiss={dismissMenu} actions={newTabActions(text, add)} />}
    {menu && menu !== 'new' && <BrowserTabMenu top={toolbarHeight} dismiss={dismissMenu}
      anchor={menu === 'all' ? undefined : menu} actions={menu === 'all'
        ? [{ label: text('market.browserCloseAllTabs'), icon: 'close-outline', run: closeAll }]
        : [{ label: text('market.close'), shortcut: 'Ctrl+W', icon: 'close-outline', run: () => remove(menu.id) },
          { label: text('market.browserCloseOtherTabs'), icon: 'close-outline',
            run: tabs.length > 1 ? () => tabs.filter(tab => tab.id !== menu.id).forEach(tab => remove(tab.id)) : undefined },
          { label: text('market.browserCloseRightTabs'), icon: 'close-outline',
            run: right.length ? () => right.forEach(tab => remove(tab.id)) : undefined },
          ...(selection.quote ? [{ label: text('market.browserQuoteSelection'), icon: 'text-outline' as const,
            run: selection.quote }] : []),
          { label: text('market.browserReferencePage'), icon: 'link-outline', run: canReference && reference ? () => reference(menu.id) : undefined },
          { label: text('market.browserAnnotateAndReference'), icon: 'pencil-outline',
            run: annotate && (() => annotate(menu.id)) }]} />}
    </View>
    </GestureHandlerRootView>
  </SafeAreaView>;
}

const useTabStyles = createThemedStyles(color => ({
  content: { flex: 1 },
  page: { flex: 1, backgroundColor: color('#f7faf7', 'canvas') },
  toolbar: { flexDirection: 'row', alignItems: 'center', padding: 8, gap: 8 },
  icon: { minWidth: 40, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  heading: { ...textMetrics(17, 24), flex: 1, fontWeight: '600', color: color('#17211b', 'ink') },
  search: { ...textMetrics(14, 22), marginHorizontal: 16, marginBottom: 16, minHeight: 48,
    paddingHorizontal: 16, borderRadius: 24, color: color('#17211b', 'ink'),
    backgroundColor: color('#ffffff', 'surface'), borderWidth: 1, borderColor: color('#dfe5df', 'border') },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingHorizontal: 16, paddingBottom: 24 },
  card: { flexGrow: 0, borderRadius: 16, borderWidth: 2, overflow: 'hidden',
    borderColor: color('#dfe5df', 'border'), backgroundColor: color('#ffffff', 'surface') },
  selected: { borderColor: color('#0b8065', 'accent') },
  cardHeader: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingLeft: 10, paddingRight: 40 },
  cardClose: { position: 'absolute', top: 0, right: 0 },
  title: { ...textMetrics(13, 20), flex: 1, fontWeight: '600', color: color('#17211b', 'ink') },
  preview: { aspectRatio: 0.85, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    backgroundColor: color('#f1f5f2', 'canvas') },
  url: { ...textMetrics(11, 18), paddingHorizontal: 10, paddingVertical: 7, color: color('#718078', 'muted') },
  empty: { ...textMetrics(14, 22), textAlign: 'center', width: '100%', padding: 24,
    color: color('#718078', 'muted') },
}));
