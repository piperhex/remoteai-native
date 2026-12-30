import { useThemeColor } from '../../theme/store';
import { t, getLocale, useLanguage } from '../../i18n';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { gitGraph, GRAPH_ROW_HEIGHT, type GraphLine, type GraphRow } from '../../../vendor/shared/remote-chat/gitGraph';
import type { RemoteGit } from '../../../vendor/shared/remote-chat/useRemoteGit';
import { GIT_HISTORY_CONTENT_WIDTH, GIT_HISTORY_DATE_FORMAT } from '../../../vendor/shared/remote-chat/gitHistoryLayout';
import { useGitStyles as useStyles } from './styles';
import { useGitHistoryScroll } from './useGitHistoryScroll';
import { SheetGestureScrollView as ScrollView } from '../../components/SheetScrollGesture';
import { GIT_LONG_PRESS_MS } from '../../../vendor/shared/remote-chat/gitMenu';
import type { GitCommit } from '../../../vendor/shared/remote-chat/gitTypes';
import { GitHistoryRepository } from './GitHistoryRepository';

function Line({ line }: { line: GraphLine }) {
  useLanguage();
  const dx = line.x2 - line.x1;
  const dy = line.y2 - line.y1;
  const length = Math.hypot(dx, dy);
  return <View style={{ position: 'absolute', height: 2, width: length, backgroundColor: line.color,
    left: (line.x1 + line.x2) / 2 - length / 2, top: (line.y1 + line.y2) / 2 - 1,
    transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }] }} />;
}

function Graph({ row }: { row: GraphRow }) {
  const color = useThemeColor();
  useLanguage();
  return <View accessible={false} style={{ width: row.width, height: GRAPH_ROW_HEIGHT, flexShrink: 0 }}>
    {row.lines.map((line, index) => <Line key={index} line={line} />)}
    <View style={{ position: 'absolute', width: 9, height: 9, borderRadius: 5, backgroundColor: row.color,
      borderColor: color('#fff', 'border'), borderWidth: 1, left: row.x - 4.5, top: GRAPH_ROW_HEIGHT / 2 - 4.5 }} />
  </View>;
}

export function GitHistory({ panel, connected, onMenu, onRepositories }: {
  panel: RemoteGit; connected: boolean; onMenu: (commit: GitCommit) => void; onRepositories?: () => void;
}) {
  const styles = useStyles();
  useLanguage();
  const [width, setWidth] = useState(0);
  // Legacy peers lack the timeline bridge needed for arrow previews. Keep the full connections visible.
  const graph = useMemo(() => gitGraph(panel.commits, { longEdges: true, pendingParents: panel.hasMore }),
    [panel.commits, panel.hasMore]);
  const { failed, loadingMore, retry, onLayout, ...scrollProps } = useGitHistoryScroll(panel, connected);
  return <><GitHistoryRepository panel={panel} connected={connected} open={onRepositories} />
    <ScrollView key={panel.historyRepository} style={styles.fill} {...scrollProps} onLayout={event => {
    setWidth(event.nativeEvent.layout.width); onLayout(event);
  }}>
    {panel.changes && !panel.busy && !panel.commits.length &&
      <Text style={styles.notice}>{t("client.git.noCommitsYet")}</Text>}
    <ScrollView horizontal>
      <View>{graph.rows.map(row => <Pressable key={`${row.commit.repository ?? ''}:${row.commit.hash}`} accessibilityRole="button"
        accessibilityLabel={`${row.commit.hash.slice(0, 8)} ${row.commit.subject}`}
        style={[styles.historyRow, { width: Math.max(width, row.width + GIT_HISTORY_CONTENT_WIDTH) }]}
        delayLongPress={GIT_LONG_PRESS_MS} onLongPress={() => onMenu(row.commit)}
        disabled={!connected || panel.busy} onPress={() => panel.setDetail({ kind: 'files', commit: row.commit })}>
        <Graph row={row} />
        <View style={styles.historyText}>
          <View style={styles.historySummary}>
            <Text numberOfLines={1} style={[styles.subject, styles.historySubject]}>{row.commit.subject}</Text>
            {!!row.commit.refs.length && <View style={styles.refs}>{row.commit.refs.map(ref =>
              <Text key={ref} numberOfLines={1} style={styles.ref}>{ref}</Text>)}</View>}
          </View>
          <View style={styles.historyMetadata}>
            <Text style={[styles.meta, styles.historyHash]}>{row.commit.hash.slice(0, 8)}</Text>
            <Text numberOfLines={1} style={[styles.meta, styles.fill]}>{row.commit.author}</Text>
            <Text numberOfLines={1} style={styles.meta}>{
              new Date(row.commit.date).toLocaleString(getLocale(), GIT_HISTORY_DATE_FORMAT)}</Text>
          </View>
        </View>
      </Pressable>)}</View>
    </ScrollView>
    {panel.hasMore && <View style={styles.button}>
      {loadingMore && <Text accessibilityLiveRegion="polite" style={styles.meta}>{t("client.projectBrowser.loading")}</Text>}
      {failed && <Pressable accessibilityRole="button" disabled={panel.busy || !connected} onPress={retry}>
        <Text style={styles.buttonText}>{t("client.terminal.retry")}</Text></Pressable>}
    </View>}
  </ScrollView></>;
}
