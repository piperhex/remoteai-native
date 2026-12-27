const SETTLE_DURATION = 160;
interface TabBox { element: HTMLElement; id: string; left: number; width: number; offset: number }

function measureTabs(strip: HTMLElement): TabBox[] {
  const left = strip.getBoundingClientRect().left - strip.scrollLeft;
  return [...strip.querySelectorAll<HTMLElement>('[data-overflow-tab], [data-tab-dock-preview]')].map(element => {
    element.getAnimations().forEach(animation => animation.cancel());
    const rect = element.getBoundingClientRect();
    return { element, id: element.dataset.path ?? '', left: rect.left - left, width: rect.width, offset: 0 };
  });
}

/** Translate only the tab chrome: page DOM and the committed order stay untouched until release. */
export function browserTabDragLayout(strip: HTMLElement, element: HTMLElement) {
  const tabs = measureTabs(strip);
  const sourceIndex = tabs.findIndex(tab => tab.element === element);
  const source = tabs[sourceIndex];
  const others = tabs.filter(tab => tab !== source);
  const gap = Number.parseFloat(getComputedStyle(strip).columnGap) || 0;
  const width = tabs.at(-1)!.left + tabs.at(-1)!.width;
  const shift = source.width + gap;
  const preview = (delta: number) => {
    const left = Math.max(0, Math.min(width - source.width, source.left + delta));
    let insertion = sourceIndex;
    for (const [index, tab] of tabs.entries()) {
      const middle = tab.left + tab.width / 2;
      if (index < sourceIndex && left < middle) insertion = Math.min(insertion, index);
      if (index > sourceIndex && left + source.width > middle) insertion = index;
    }
    for (const [index, tab] of tabs.entries()) {
      tab.offset = tab === source ? left - source.left
        : index < sourceIndex && index >= insertion ? shift
        : index > sourceIndex && index <= insertion ? -shift : 0;
      tab.element.style.transform = `translateX(${tab.offset}px)`;
      tab.element.toggleAttribute('data-tab-displaced', tab !== source && tab.offset !== 0);
    }
    if (insertion === sourceIndex) return;
    const target = others[insertion] ?? others.at(-1);
    return target && { id: target.id, after: insertion === others.length };
  };
  return {
    preview,
    previewIncoming(clientX: number, grab: number) {
      const left = clientX - strip.getBoundingClientRect().left + strip.scrollLeft - grab;
      const last = others.at(-1);
      return preview(left - source.left) ?? (last && { id: last.id, after: true });
    },
    finish(target?: { id: string; after: boolean }, animate = true) {
      const order = target ? [...others] : [...tabs];
      if (target) order.splice(order.findIndex(tab => tab.id === target.id) + Number(target.after), 0, source);
      let left = tabs[0].left;
      for (const tab of order) {
        const delta = tab.left + tab.offset - left;
        tab.element.style.removeProperty('transform'); tab.element.removeAttribute('data-tab-displaced');
        if (animate && delta && tab.element.isConnected && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          tab.element.animate([{ transform: `translateX(${delta}px)` }, { transform: 'translateX(0px)' }],
            { duration: SETTLE_DURATION, easing: 'ease-out' });
        }
        left += tab.width + gap;
      }
    },
  };
}
