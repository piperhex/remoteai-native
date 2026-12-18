import { expect, it, vi } from 'vitest';
import { nearProjects } from './useProjectViewport';
import type { ProjectEntry } from '../../vendor/shared/chat/directory/projects';

vi.mock('../../vendor/shared/cli-gui/context', () => ({ useCliGui: () => null }));
const sections = Array.from({ length: 101 }, (_, index) =>
  ({ id: 'project:' + index, collapsed: index === 5, data: [] }));
const entries = new Map<string, ProjectEntry>(sections.map(({ id }) =>
  [id, { key: id, kind: 'project', label: id, count: 5, loaded: 0, updatedAt: 0 }]));

it('only previews visible and near-future headings and accounts for collapsed groups and skeleton rows', () => {
  const visible = new Set(['project:3', 'project:4']);
  expect(nearProjects(sections, visible, { entries, screens: 0.5 }, 800))
    .toEqual(['project:3', 'project:4', 'project:6', 'project:7']);
  expect(nearProjects(sections, visible, { entries, screens: 0.25 }, 800))
    .toEqual(['project:3', 'project:4', 'project:6']);
  expect(nearProjects(sections, new Set(), { entries, screens: 0.5 }, 800)).toEqual([]);
});

it('jumps straight to the oldest visible section without loading the intervening chats', () => {
  const visible = new Set(['project:99']);
  expect(nearProjects(sections, visible, { entries, screens: 0.5 }, 800)).toEqual(['project:99', 'project:100']);
});
