import { createRef, useEffect, useRef, useState } from 'react';
import { Animated, type LayoutRectangle, type ScrollView, type ScrollViewProps, type View } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import { rootFolder } from '../../vendor/shared/library/tree';
import type { TreeRow } from '../../vendor/shared/library/treeRows';
import type { LibraryList } from '../../vendor/shared/library/actions';

interface Point { absoluteX: number; absoluteY: number }
interface Preview { item: TreeRow; target?: string }
const edge = 36;
const expandDelay = 650;

function contains(area: LayoutRectangle | undefined, { absoluteX: x, absoluteY: y }: Point) {
  return area && x >= area.x && x < area.x + area.width && y >= area.y && y < area.y + area.height;
}

/** Hit test in scroll content coordinates even when rows move during a drag. */
class TreeDrag {
  readonly root = createRef<View>();
  readonly list = createRef<View>();
  readonly scrollRef = createRef<ScrollView>();
  readonly rows = new Map<string, LayoutRectangle>();
  readonly translateY = new Animated.Value(0);
  private toolbar?: LayoutRectangle;
  private viewport?: LayoutRectangle;
  private offset = 0;
  private preview?: Preview;
  private point?: Point;
  private hoverTimer?: ReturnType<typeof setTimeout>;
  private scrollTimer?: ReturnType<typeof setInterval>;

  constructor(private current: () => LibraryList, private show: (preview?: Preview) => void) {}

  onScroll: NonNullable<ScrollViewProps['onScroll']> = event => {
    this.offset = event.nativeEvent.contentOffset.y;
    if (this.preview && this.point) this.update(this.point);
  };

  measure = () => {
    // Gesture Handler uses the app root. measureInWindow subtracts the Android status bar in edge-to-edge mode.
    this.root.current?.measure((_, __, width, height, x, y) => { this.toolbar = { x, y, width, height }; });
    this.list.current?.measure((_, __, width, height, x, y) => { this.viewport = { x, y, width, height }; });
  };

  private target(point: Point) {
    if (contains(this.toolbar, point)) return rootFolder;
    if (!this.viewport || !contains(this.viewport, point)) return;
    const y = point.absoluteY - this.viewport.y + this.offset;
    for (const item of this.current().tree.entries) {
      const row = this.rows.get(item.id);
      if (!row || row.y + row.height <= y) continue;
      return row.y <= y && item.kind === 'folder' ? item.id : undefined;
    }
    return rootFolder;
  }

  private scroll = () => {
    const { point, viewport } = this;
    if (!point || !viewport || !contains(viewport, point)) return;
    const y = point.absoluteY - viewport.y;
    const direction = y < edge ? -1 : Number(y > viewport.height - edge);
    if (direction) this.scrollRef.current?.scrollTo({ y: Math.max(0, this.offset + direction * 12), animated: false });
  };

  update = (point: Point) => {
    if (!this.preview) return;
    this.point = point;
    const top = this.viewport?.y ?? point.absoluteY;
    this.translateY.setValue(Math.max(-100, point.absoluteY - top - 58));
    const { item } = this.preview;
    const id = this.target(point);
    const target = id !== undefined && this.current().tree.canMove(item, id) ? id : undefined;
    if (this.preview.target === target) return;
    this.preview = { item, target };
    this.show(this.preview);
    clearTimeout(this.hoverTimer);
    if (target) this.hoverTimer = setTimeout(() => {
      const view = this.current();
      const row = view.tree.entries.find(entry => entry.id === target);
      if (row?.kind === 'folder' && !row.expanded) view.tree.select(row);
    }, expandDelay);
  };

  cancel = () => {
    clearTimeout(this.hoverTimer);
    clearInterval(this.scrollTimer);
    this.point = undefined;
    this.preview = undefined;
    this.show();
  };

  start(item: TreeRow, point: Point) {
    if (this.preview) this.cancel();
    this.preview = { item };
    this.show(this.preview);
    this.update(point);
    this.scrollTimer = setInterval(this.scroll, 28);
  }

  finish(id: string, point: Point, success: boolean) {
    if (this.preview?.item.id !== id) return;
    this.update(point);
    const { item, target } = this.preview;
    this.cancel();
    if (success && target !== undefined) this.current().tree.move(item, target);
  }
}

// Reanimated transforms gesture callbacks. Capture the session explicitly so no callback depends on its receiver.
export function treeGesture(drag: TreeDrag, item: TreeRow, enabled: boolean) {
  return Gesture.Pan().minDistance(6).maxPointers(1).runOnJS(true).enabled(enabled)
    .onBegin(drag.measure)
    .onStart(event => drag.start(item, event))
    .onUpdate(drag.update)
    .onFinalize((event, success) => drag.finish(item.id, event, success));
}

export function useTreeDrag(view: LibraryList) {
  const current = useRef(view);
  current.current = view;
  const [preview, show] = useState<Preview>();
  const [drag] = useState(() => new TreeDrag(() => current.current, show));
  const enabled = view.active && !view.dialog && !view.busy;
  useEffect(() => drag.cancel, [drag, view.tree.library]);
  useEffect(() => { if (!enabled) drag.cancel(); }, [enabled, drag]);
  return { drag, preview, enabled };
}
