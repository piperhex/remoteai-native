import { useCallback, useEffect, useRef } from 'react';
import type { SectionList, ViewToken } from 'react-native';
import { previewGap, type ProjectPages } from '../../vendor/shared/chat/directory/useProjectPages';

interface Section { id: string; collapsed: boolean; data: unknown[] }
const HEADER_HEIGHT = 44;
export const PROJECT_ROW_HEIGHT = 46;

export function nearProjects(sections: Section[], visible: Set<string>,
  pages: Pick<ProjectPages, 'screens' | 'entries'>, height: number) {
  const keys: string[] = [];
  let remaining = height * pages.screens;
  let reached = false;
  for (const section of sections) {
    const active = visible.has(section.id);
    if (active) reached = true;
    if (!reached) continue;
    if (!active && remaining <= 0) break;
    if (!section.collapsed) keys.push(section.id);
    if (!active) {
      const space = section.collapsed ? 0 : section.data.length + previewGap(pages.entries.get(section.id));
      remaining -= HEADER_HEIGHT + space * PROJECT_ROW_HEIGHT;
    }
  }
  return keys;
}

export function useProjectViewport(sections: Section[], pages: ProjectPages) {
  const list = useRef<Pick<SectionList<unknown>, 'scrollToLocation'> | null>(null);
  const visible = useRef(new Set<string>());
  const height = useRef(0);
  const current = useRef({ sections, pages });
  current.current = { sections, pages };
  const check = useCallback(() => {
    const { sections, pages } = current.current;
    if (pages.enabled) pages.preview(nearProjects(sections, visible.current, pages, height.current));
  }, []);
  const onViewableItemsChanged = useCallback(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const keys = new Set<string>();
    for (const token of viewableItems) {
      const key = (token as ViewToken & { section?: Section }).section?.id;
      if (key) keys.add(key);
    }
    visible.current = keys;
    check();
  }, [check]);
  useEffect(check, [check, sections, pages.preview]);
  function beforeCollapse(key: string) {
    const sectionIndex = sections.findIndex(section => section.id === key);
    if (sectionIndex < 0 || sections[sectionIndex].data.length * PROJECT_ROW_HEIGHT < height.current) return;
    list.current?.scrollToLocation({ sectionIndex, itemIndex: 0, animated: false });
  }
  return { list, onViewableItemsChanged, height, beforeCollapse };
}
