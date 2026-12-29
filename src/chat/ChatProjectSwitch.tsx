import { displayError } from '../i18n/index';
import { useState } from 'react';
import Feather from '@expo/vector-icons/Feather';
import { ActivityIndicator, Keyboard, Pressable, Text, View } from 'react-native';
import { t, useLanguage } from '../i18n';
import { createThemedStyles } from '../theme/styles';
import { useThemeColor } from '../theme/store';
import { textMetrics } from '../theme/text';
import { BottomSheet } from '../components/BottomSheet';
import { SheetFlatList, SheetInset, SHEET_READABLE_WIDTH } from '../components/SheetScrollView';
import { useProjectSwitch, type ProjectSwitchProps } from '../../vendor/shared/remote-chat/client/useProjectSwitch';
import { ChatProjectPicker } from './ChatProjectPicker';
import { GitProjectSheet } from './git/GitProjectSheet';
import { ChatProjectBranch } from './ChatProjectBranch';

const BAR_GAP = 4;
const LABEL_GAP = 7;
const BUTTON_INSET = 8;
const FOLDER_ICON = 16;
const CHEVRON_ICON = 14;
const PROJECT_ICON_AND_SPACING_WIDTH = FOLDER_ICON + CHEVRON_ICON + 2 * (LABEL_GAP + BUTTON_INSET);

export function ChatProjectSwitch(props: ProjectSwitchProps) {
  useLanguage();
  const styles = useStyles();
  const color = useThemeColor();
  const picker = useProjectSwitch(props);
  const label = picker.label || t("client.chat.noProjectSelected");
  const [width, setWidth] = useState(0);
  const [labelWidth, setLabelWidth] = useState(0);
  const available = Math.max(0, width - BAR_GAP);
  const branchWidth = available - Math.min(available / 2, labelWidth + PROJECT_ICON_AND_SPACING_WIDTH);
  return <View style={styles.bar} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    {picker.branchPicker && <View style={styles.measure} pointerEvents="none" accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <Text style={styles.label} numberOfLines={1} onLayout={event => setLabelWidth(event.nativeEvent.layout.width)}>
        {label}</Text>
    </View>}
    <Pressable accessibilityRole="button" accessibilityLabel={t("client.chat.chooseProject")} disabled={picker.disabled}
      accessibilityState={{ disabled: picker.disabled, expanded: !!picker.screen }}
      style={[styles.trigger, picker.disabled && styles.disabled]}
      onPress={() => { Keyboard.dismiss(); picker.open(); }}>
      <Feather name="folder" size={FOLDER_ICON} color={color('#6f8177', 'muted')} />
      <Text numberOfLines={1} ellipsizeMode="tail" style={styles.label}>
        {label}</Text>
      <Feather name="chevron-down" size={CHEVRON_ICON} color={color('#6f8177', 'muted')} />
    </Pressable>
    {picker.branchPicker && <ChatProjectBranch key={picker.cwd} {...picker.branchPicker} maxWidth={branchWidth} />}
    {picker.screen === 'projects' && !picker.disabled && <BottomSheet visible fullWidthContent
      title={t("client.chat.chooseProject")} onClose={picker.close}
      stackActions actions={[
        { label: t("client.conversation.newProject"), tone: 'primary', onPress: picker.create },
        { label: t('client.gitProject.new'), onPress: picker.git },
      ]}>
      <SheetInset style={styles.readable}>
        {picker.loading && <ActivityIndicator accessibilityLabel={t("client.projectBrowser.loading")} />}
        {!!picker.error && <View>
          <Text accessibilityRole="alert" style={styles.message}>{displayError(picker.error)}</Text>
          <Pressable accessibilityRole="button" onPress={picker.retry}>
            <Text style={styles.message}>{t("client.terminal.retry")}</Text>
          </Pressable></View>}
      </SheetInset>
      <SheetFlatList data={picker.projects} keyExtractor={project => project.cwd} style={styles.list}
        contentContainerStyle={styles.readable} keyboardShouldPersistTaps="handled" nestedScrollEnabled
        ListHeaderComponent={<Pressable accessibilityRole="button"
          accessibilityLabel={t('client.projectPicker.workWithoutProject')}
          accessibilityState={{ selected: !picker.cwd }} onPress={() => picker.choose(null)}
          style={[styles.option, !picker.cwd && styles.selected]}>
          <Feather name="folder-minus" size={18} color={color('#6f8177', 'muted')} />
          <Text style={[styles.name, styles.details]}>{t('client.projectPicker.workWithoutProject')}</Text>
          {!picker.cwd && <Feather name="check" size={18} color={color('#14806f', 'accent')} />}
        </Pressable>}
        ListEmptyComponent={!picker.loading && !picker.error
          ? <Text style={styles.message}>{t("client.conversation.noProjectsYet")}</Text> : null}
        renderItem={({ item }) => <Pressable accessibilityRole="button" accessibilityLabel={item.label}
          accessibilityState={{ selected: item.cwd === picker.cwd }} onPress={() => picker.choose(item)}
          style={[styles.option, item.cwd === picker.cwd && styles.selected]}>
          <Feather name="folder" size={18} color={color('#6f8177', 'muted')} />
          <View style={styles.details}><Text style={styles.name}>{item.label}</Text>
            <Text style={styles.path}>{item.cwd}</Text></View>
          {item.cwd === picker.cwd && <Feather name="check" size={18} color={color('#14806f', 'accent')} />}
        </Pressable>} />
    </BottomSheet>}
    {picker.screen === 'git' && !picker.disabled && <GitProjectSheet cwd={picker.cwd}
      projects={picker.projects} sync={props.controller.guiTools.git.sync}
      mutate={props.controller.guiTools.projectBrowser.mutate} load={props.controller.loadProjectDirectories}
      close={picker.close} choose={picker.choose} />}
    {picker.screen === 'create' && !picker.disabled && <ChatProjectPicker cwd={picker.cwd}
      title={t("client.conversation.newProject")} load={props.controller.loadProjectDirectories}
      projects={picker.projects} mutate={props.controller.guiTools.projectBrowser.mutate}
      close={picker.close} choose={picker.choose} />}
  </View>;
}

const useStyles = createThemedStyles(color => ({
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: BAR_GAP, marginHorizontal: 24 },
  // Measure the project label independently of its truncated button so either side can use spare width.
  measure: { position: 'absolute', left: 0, right: 0, alignItems: 'flex-start', opacity: 0 },
  trigger: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, minWidth: 0, gap: LABEL_GAP,
    maxWidth: '100%', minHeight: 36, paddingHorizontal: BUTTON_INSET, paddingVertical: 6, borderRadius: 10 },
  label: { flexShrink: 1, color: color('#6f8177', 'muted'), ...textMetrics(13, 20) },
  disabled: { opacity: 0.5 },
  readable: { width: '100%', maxWidth: SHEET_READABLE_WIDTH, alignSelf: 'center' },
  list: { maxHeight: 340, flexGrow: 0 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, padding: 10, borderRadius: 10 },
  selected: { backgroundColor: color('#e6f8f1', 'canvas') },
  details: { flex: 1, minWidth: 0 },
  name: { color: color('#13231c', 'ink'), ...textMetrics(14, 22) },
  path: { color: color('#6f8177', 'muted'), ...textMetrics(12, 18), marginTop: 4 },
  message: { color: color('#6f8177', 'muted'), ...textMetrics(13, 20), padding: 12 },
}));
