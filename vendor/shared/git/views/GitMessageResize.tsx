import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { t } from '../../localization/browserClient';

interface Props {
  editor: RefObject<HTMLTextAreaElement>;
  resize: (height?: number) => void;
}

export function GitMessageResize({ editor, resize }: Props) {
  const drag = useRef<{ y: number; height: number }>();
  const fraction = useRef<number>();
  const [percentage, setPercentage] = useState(25);
  useLayoutEffect(() => {
    const area = editor.current;
    const panel = area?.closest('.chat-git');
    if (!area || !panel) return;
    const update = () => {
      if (!panel.clientHeight) return;
      if (fraction.current !== undefined) resize(fraction.current * panel.clientHeight);
      const percent = Math.round(100 * area.offsetHeight / panel.clientHeight);
      setPercentage(Math.min(50, Math.max(10, percent)));
    };
    const observer = new ResizeObserver(update);
    update();
    observer.observe(area);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [editor, resize]);
  const adjust = (height?: number) => {
    const limit = editor.current?.closest('.chat-git')?.clientHeight;
    if (!limit) return;
    fraction.current = height === undefined ? undefined : Math.min(.5, Math.max(.1, height / limit));
    resize(fraction.current === undefined ? undefined : limit * fraction.current);
  };
  return <div role="separator" className="git-message-resize" tabIndex={0}
    aria-label={t('client.gitStaging.resizeMessage')} aria-valuenow={percentage}
    aria-valuemin={10} aria-valuemax={50} aria-orientation="horizontal"
    onDoubleClick={() => adjust()}
    onPointerDown={event => {
      if (event.button !== 0 || !editor.current) return;
      drag.current = { y: event.clientY, height: editor.current.offsetHeight };
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onLostPointerCapture={() => { drag.current = undefined; }}
    onPointerMove={event => {
      if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
      adjust(drag.current.height + drag.current.y - event.clientY);
    }}
    onKeyDown={event => {
      if (!editor.current) return;
      const current = editor.current.offsetHeight;
      const heights = { ArrowUp: current + 16, ArrowDown: current - 16, Home: 0, End: Infinity, Enter: undefined };
      if (!Object.hasOwn(heights, event.key)) return;
      event.preventDefault();
      adjust(heights[event.key as keyof typeof heights]);
    }} />;
}
