import { theme } from 'antd';
import { forwardRef, useState, type CSSProperties, type HTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import { t } from '../../localization/browserClient';
import { blameRecencyOpacity, commitDateTime } from '../../project-browser/blame';
import { GitContextMenu } from '../views/GitContextMenu';
import { GitIcon } from '../views/GitIcon';
import { useGitTheme } from '../views/gitTheme';
import { loading, type BlameLine, type PaneBlame } from './useDiffBlame';
import './blame.less';

interface TriggerProps extends HTMLAttributes<HTMLDivElement> {
  inspect: (line: BlameLine) => void;
}

function hit(target: EventTarget | null): BlameLine | undefined {
  if (!(target instanceof Element) || target.closest('.git-diff-select')) return;
  const gutter = target.closest<HTMLElement>('.git-diff-gutter');
  // In unified view both numbers can be visible. An explicit hit on the old number wins.
  const old = Number(target.closest<HTMLElement>('[data-blame-old]')?.dataset.blameOld);
  if (old) return { side: 'left', number: old };
  const side = gutter?.dataset.blameSide;
  const number = Number(gutter?.dataset.blameLine);
  if (number && (side === 'left' || side === 'right')) return { side, number };
}

// Delegate to one dropdown per virtualized pane. Code, folding and staging controls keep their own gestures.
const Trigger = forwardRef<HTMLDivElement, TriggerProps>(function Trigger(props, ref) {
  const { inspect, onContextMenu, ...attrs } = props;
  return <div {...attrs} ref={ref}
    onContextMenu={event => {
      // GitContextMenu synthesizes a context menu on the trigger when a long press completes.
      const target = event.target === event.currentTarget
        ? document.elementFromPoint(event.clientX, event.clientY) : event.target;
      const line = hit(target);
      if (!line) return;
      inspect(line);
      onContextMenu?.(event);
    }} />;
});

function Details({ blame, line }: { blame: PaneBlame; line: BlameLine }) {
  const result = blame.lookup(line);
  if (typeof result === 'string') return <div className="git-diff-blame-details" role="status">{t(result)}</div>;
  if (!result) return <div className="git-diff-blame-details">{t('client.gitBlame.uncommitted')}</div>;
  return <div className="git-diff-blame-details">
    <strong dir="auto">{result.author}</strong>
    <time>{commitDateTime(result)} {result.timezone}</time>
    <div><code>{result.hash.slice(0, 8)}</code> <bdi>{result.summary}</bdi></div>
  </div>;
}

export function BlameMenu({ blame, style, children }: {
  blame?: PaneBlame; style: CSSProperties; children: ReactNode;
}) {
  const [line, setLine] = useState<BlameLine>();
  const colors = useGitTheme();
  const { token } = theme.useToken();
  const attrs = { style, children, className: 'git-diff-source', 'data-annotated': blame?.enabled };
  if (!blame) return <div {...attrs} />;
  const label = t(blame.enabled ? 'client.gitBlame.hideAnnotations' : 'client.gitBlame.annotate');
  const status = line && blame.lookup(line);
  const disabled = !blame.enabled && typeof status === 'string' && status !== loading;
  return <GitContextMenu overlayClassName="git-diff-blame-menu" destroyOnHidden autoFocus
    acceptPress={target => !!hit(target)}
    align={{ offset: [0, token.fontSize + 3], overflow: { adjustX: true, adjustY: true, shiftX: true, shiftY: true } }}
    popupRender={menu => <div className="git-diff-blame-popup" style={colors}>
      {line && <Details blame={blame} line={line} />}{menu}
    </div>}
    menu={{ items: [{ key: 'blame', label, disabled, icon: <GitIcon name={blame.enabled ? 'accept' : 'commit'} /> }],
      onClick: blame.toggle }}>
    <Trigger {...attrs} inspect={next => { setLine(next); blame.inspect(next.side); }} />
  </GitContextMenu>;
}

function openDetails(event: MouseEvent<HTMLButtonElement>) {
  const button = event.currentTarget;
  const rect = button.getBoundingClientRect();
  button.dispatchEvent(new MouseEvent('contextmenu', {
    bubbles: true, cancelable: true, button: 2,
    clientX: event.detail ? event.clientX : rect.left, clientY: event.detail ? event.clientY : rect.bottom,
  }));
}

export function Annotation({ blame, line }: { blame: PaneBlame; line: BlameLine }) {
  const result = blame.lookup(line);
  const commit = typeof result === 'string' ? undefined : result;
  const date = commit && commitDateTime(commit);
  const label = typeof result === 'string' ? t(result)
    : result ? result.author + ' · ' + date : t('client.gitBlame.uncommitted');
  const opacity = commit && blameRecencyOpacity(commit.time, blame.now);
  return <button type="button" className="git-diff-blame" aria-label={label} aria-haspopup="menu"
    data-commit={commit?.hash} style={{ '--gd-age': opacity } as CSSProperties} onClick={openDetails}>
    {commit && date ? <>
      <time><span>{date.slice(0, 5)}</span>{date.slice(5, 10)}<span>{date.slice(10)}</span></time>
      <bdi>{commit.author}</bdi>
    </> : <span>{result === loading ? '…' : result ? '—' : label}</span>}
  </button>;
}
