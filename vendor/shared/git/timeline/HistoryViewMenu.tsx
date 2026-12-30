import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Dropdown, Grid, type MenuProps } from 'antd';
import { t } from '../../localization/browserClient';
import { GitIcon } from '../views/GitIcon';
import { useGitTheme } from '../views/gitTheme';
import type { LogOption, LogOptions } from './logOptions';
import './historyViewMenu.less';

interface Props {
  options: LogOptions;
  toggle: (key: LogOption) => void;
  active: boolean;
  metadata: boolean;
  filteredBranch: boolean;
}

interface Columns { inline: boolean; expanded: boolean; toggle: () => void }

function menuItems({ options, metadata, filteredBranch, toggle }: Props, columns: Columns): MenuProps['items'] {
  const item = (key: LogOption, disabled = false) => ({
    key, disabled, role: 'menuitemcheckbox', 'aria-checked': options[key],
    label: t(`client.gitTimeline.${key}`),
    title: key === 'notPicked' && !filteredBranch ? t('client.gitTimeline.pickHint') : '',
    icon: <GitIcon name="accept" className={options[key] ? 'gt-checked' : 'gt-unchecked'} />,
    onClick: () => toggle(key),
  });
  const label = t('client.gitTimeline.columns');
  const items = [item('authorColumn'), item('dateColumn'), item('hashColumn')];
  const columnGroup = columns.inline ? [
    { key: 'columns', className: 'gt-inline-columns', 'aria-expanded': columns.expanded, onClick: columns.toggle,
      label: <span>{label}<GitIcon name={columns.expanded ? 'down' : 'right'} /></span> },
    ...columns.expanded ? items.map(entry => ({ ...entry, className: 'gt-column-option' })) : [],
  ] : [{ key: 'columns', label, popupClassName: 'gt-columns-menu', children: items }];
  return [
    { type: 'group', label: t('client.gitTimeline.show'), children: [
      item('compactRefs'), item('tagNames'), item('longEdges'), item('commitTimestamp', !metadata),
      item('refsLeft'),
      ...columnGroup,
    ] },
    { type: 'divider' },
    { type: 'group', label: t('client.gitTimeline.highlight'), children: [
      item('myCommits', !metadata), item('mergeCommits'), item('currentBranch'), item('notPicked', !metadata),
    ] },
  ];
}

export function HistoryViewMenu(props: Props) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [height, setHeight] = useState<number>();
  const { sm } = Grid.useBreakpoint();
  const columns = { inline: sm === false, expanded, toggle: () => setExpanded(value => !value) };
  const button = useRef<HTMLButtonElement>(null);
  const theme = useGitTheme();
  const label = t('client.gitTimeline.viewOptions');
  useLayoutEffect(() => {
    if (!open) return;
    const fit = () => {
      const rect = button.current?.getBoundingClientRect();
      if (rect) setHeight(Math.max(rect.top, window.innerHeight - rect.bottom) - 16);
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [open]);
  useEffect(() => { if (!props.active) setOpen(false); }, [props.active]);
  useEffect(() => {
    if (!open) { setExpanded(false); return; }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('keydown', escape, true);
    return () => document.removeEventListener('keydown', escape, true);
  }, [open]);
  const style = { ...theme, '--gt-menu-height': height && height + 'px' } as CSSProperties;
  return <Dropdown open={open} trigger={['click']} placement="bottomRight" autoFocus
    overlayClassName="gt-view-menu" overlayStyle={style}
    onOpenChange={(next, info) => { if (info.source !== 'menu') setOpen(next); }}
    menu={{ items: menuItems(props, columns), selectable: true, multiple: true, selectedKeys: [] }}>
    <button type="button" className="gt-tool gt-view-options" ref={button} title={label}
      aria-label={label} aria-haspopup="menu" aria-expanded={open}>
      <GitIcon name="eye" />
    </button>
  </Dropdown>;
}
