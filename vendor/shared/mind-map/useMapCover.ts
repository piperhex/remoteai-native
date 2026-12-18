import { useEffect, useState } from 'react';
import type { MapController } from './controller';
import type { MapLibrary } from './library';

/** Only visible files enter the preview download queue. A selected map is already open. */
export function useMapCover(library: MapLibrary, file: MapController, visible: boolean) {
  const [cover, setCover] = useState<{ tree: MapController['tree']; active?: string; url?: string }>();
  const { active, id } = file.file;
  const tree = file.tree;
  const selected = library.current() === file;
  useEffect(() => {
    if (!visible || !id || selected) return;
    let disposed = false;
    async function load() {
      const record = await library.prepare(id!);
      if (disposed) return;
      const url = await library.covers.read(record);
      if (!disposed) setCover({ tree, active, url });
    }
    void load().catch(() => { /* Unavailable previews can be retried by opening their file. */ });
    return () => { disposed = true; };
  }, [library, file, visible, id, tree, selected, active]);
  return cover?.tree === tree && cover.active === active ? cover.url : undefined;
}
