// This family is drawn on a 16-unit grid so the fine strokes in the tree and both toolbars align.
const icons = {
  refresh: <path d={'M2.5 8a5.5 5.5 0 0 1 10-3.2M.75 6.5l1.75 2L4.6 7'
    + 'M13.5 8a5.5 5.5 0 0 1-10 3.2M11.4 9l2.1-1.5 1.75 2'} />,
  rollback: <path d="M5.7 1.7 2.1 5.3 5.7 9M2.4 5.3h8a3.7 3.7 0 0 1 0 7.4H6" />,
  move: <path d="M15 5H7.3m3.2-3.2L7.3 5l3.2 3.2M1 11h7.7M5.5 7.8 8.7 11l-3.2 3.2" />,
  shelve: <path d="M8 1.5v7M4.8 5.6 8 8.8l3.2-3.2M1.5 8.5h3l1.4 2h4.2l1.4-2h3v5h-13z" />,
  restore: <path d="M8 9V1.5M4.8 4.7 8 1.5l3.2 3.2M1.5 8.5h3l1.4 2h4.2l1.4-2h3v5h-13z" />,
  eye: <><path d="M.8 8s2.4-5 7.2-5 7.2 5 7.2 5-2.4 5-7.2 5S.8 8 .8 8Z" />
    <circle cx="8" cy="8" r="2.4" /></>,
  locate: <><circle cx="8" cy="8" r="6.25" /><path d="M8 .8v4M8 11.2v4M.8 8h4m6.4 0h4" /></>,
  expand: <path d="m4.5 5.2 3.5-3.4 3.5 3.4m-7 5.6 3.5 3.4 3.5-3.4" />,
  collapse: <path d="m4.5 2.4 3.5 3.4 3.5-3.4m-7 11.2L8 10.2l3.5 3.4" />,
  check: <path d="m1.3 8.8 3.1 3.1 7.4-8.1M7.3 10.9l1.5 1.3L15 5.3" />,
  add: <path d="M2.5 8h11M8 2.5v11" />,
  remove: <path d="M2.5 8h11" />,
  close: <path d="M3.4 3.4l9.2 9.2m0-9.2-9.2 9.2" />,
  loading: <path d="M8 1.5A6.5 6.5 0 1 1 1.5 8" />,
  commit: <><circle cx="8" cy="8" r="3" /><path d="M1 8h4m6 0h4" /></>,
  diff: <path d="M6.6 2H1.5v12h5.1zm2.8 0h5.1v12H9.4zM3.4 6h1.3m6.6 3.5h1.3" />,
  unified: <path d="M2 1.5h12v13H2zM4.5 5.5h2M4.5 10h2M5.5 9v2M9 5.5h2.5M9 10h2.5" />,
  spaces: <path d="M2 6v4h12V6M6 3h.5m3 0h.5M6 13h.5m3 0h.5" />,
  highlight: <path d="m2 10 8-8 4 4-8 8H2zm6-6 4 4M9 14h5" />,
  maximize: <rect x="2.5" y="2.5" width="11" height="11" rx=".8" />,
  restoreSize: <path d="M2 5.5h8.5V14H2zM5.5 5.5V2H14v8.5h-3.5" />,
  syncScroll: <path d="M4 2v12m-2.5-2.5L4 14l2.5-2.5M1.5 4.5 4 2l2.5 2.5M9 6a3 3 0 1 1 5.4-1.8
    M14.5 1.5v3h-3M15 10a3 3 0 1 0-5.4 1.8M9.5 14.5v-3h3" />,
  wrap: <path d="M1.5 3h13m-13 5h10a2.5 2.5 0 0 1 0 5h-4m2.2-2.2L7.5 13l2.2 2.2M1.5 13H4" />,
  fileList: <path d="M1.5 2h3v3h-3zM7 3.5h7.5M1.5 7h3v3h-3zM7 8.5h7.5M1.5 12h3v2h-3zM7 13h7.5" />,
  patch: <path d="M9.8 14.5H2.5v-13h7l4 4V8M9 1.8V6h4M5 9h3m-3 2.5h2m5-1.7V15m-2-2 2 2 2-2" />,
  ignore: <path d="M7.8 14.5H2.5v-13h7l4 4V8M9 1.8V6h4m-4 6h6" />,
  trash: <path d="M2 4h12m-8.5 0V1.8h5V4m-7 0 .7 10.3h7.6L12.5 4M6.7 6.7v5m2.6-5v5" />,
  copy: <><rect x="5" y="5" width="9.5" height="9.5" rx="1.3" />
    <path d="M2.5 11H2a.7.7 0 0 1-.7-.7V2.4c0-.6.5-1.1 1.1-1.1H10q1 0 1 1v.4" /></>,
  info: <><circle cx="8" cy="8" r="6.5" /><path d="M8 7.1v4.1M8 4.6v.2" /></>,
  pin: <path d="m7 2.5 6.5 6.6m-5.6-5.6L5 6.4l-2.1.2 6.5 6.5.2-2.2 2.9-2.8M6 10l-4.5 4.5" />,
  edit: <path d="m2 10-.7 4.7 4.7-.9L14.6 5 11 1.5zM9 3.7l3.5 3.5M9 14.4h5.5" />,
  remotes: <><rect x="5.5" y="1.5" width="5" height="4" rx=".8" />
    <path d="M8 5.5V8M3.5 10.5V8h9v2.5M1.4 10.6h4.3v3.9H1.4zm9 0h4.2v3.9h-4.2z" /></>,
  fork: <><circle cx="3.5" cy="3.1" r="1.8" /><circle cx="12.5" cy="3.1" r="1.8" />
    <circle cx="8" cy="12.8" r="1.8" /><path d="M3.5 5v1Q3.5 8 8 8t4.5-2V5M8 8v3" /></>,
  revert: <path d="M2 2v4h4M2.2 5.8a6.1 6.1 0 1 1 .6 5.7" />,
  rebase: <path d="M2 3h12M2 8h4M2 13h4m3-5.5h5.5v5.6H9m2-2.2L9 13l2 2" />,
  cherryPick: <><circle cx="4" cy="11" r="2.8" /><circle cx="12" cy="11.7" r="2.4" />
    <path d="M4.4 8.2Q5.2 4 10 1.5q1.8 3.1 2 7.8M10 1.5q-3.3-1-6.3.8C6.2 4 8 3.3 10 1.5" /></>,
  branch: <><circle cx="4" cy="3.2" r="1.8" /><circle cx="4" cy="12.8" r="1.8" />
    <circle cx="12" cy="4.6" r="1.8" /><path d="M4 5v6m1 0c.4-3 6.8-.9 7-4.5" /></>,
  fetch: <path d="M8 1.5v8M4.8 6.5 8 9.7l3.2-3.2M2 10v3.5h12V10" />,
  pull: <path d="M13 3 3 13m0-7v7h7" />,
  push: <path d="M3 13 13 3m-7 0h7v7" />,
  update: <path d="M5 1.8v12M2 10.8l3 3 3-3M11 14.2v-12m-3 3 3-3 3 3" />,
  request: <><circle cx="3.5" cy="3" r="1.6" /><circle cx="3.5" cy="13" r="1.6" />
    <circle cx="12.5" cy="13" r="1.6" /><path d="M3.5 4.6v6.8M7.4 4h2.8q2.3 0 2.3 2.5v4.9M10 1.5 7.5 4 10 6.5" /></>,
  down: <path d="m4.5 6.4 3.5 3.5 3.5-3.5" />,
  right: <path d="M6.4 4.5 9.9 8l-3.5 3.5" />,
  takeRight: <path d="m2.5 2.5 5.4 5.5-5.4 5.5m5.2-11 5.4 5.5-5.4 5.5" />,
  takeLeft: <path d="M13.5 2.5 8.1 8l5.4 5.5m-5.2-11L2.9 8l5.4 5.5" />,
  up: <path d="M4.5 9.6 8 6.1l3.5 3.5" />,
  left: <path d="M9.6 4.5 6.1 8l3.5 3.5" />,
  more: <g stroke="none" fill="currentColor">
    <circle cx="8" cy="3" r="1" /><circle cx="8" cy="8" r="1" /><circle cx="8" cy="13" r="1" />
  </g>,
  recent: <><circle cx="8" cy="8" r="6.25" /><path d="M8 4v4l2.6 1.8" /></>,
  generate: <path d="M6.5 3.5Q7.3 8.2 12 9q-4.7.8-5.5 5.5Q5.7 9.8 1 9q4.7-.8 5.5-5.5ZM12.7 1v4.6M10.4 3.3H15" />,
  settings: <><circle cx="8" cy="8" r="2.4" /><path d={
    'M6.6 1.3h2.8l.5 1.8 1.4.8 1.8-.5 1.4 2.4L13.2 7v2l1.3 1.2-1.4 2.4-1.8-.5-1.4.8-.5 1.8H6.6l-.5-1.8'
    + '-1.4-.8-1.8.5-1.4-2.4L2.8 9V7L1.5 5.8l1.4-2.4 1.8.5 1.4-.8z'
  } /></>,
  folder: <path fill="var(--git-folder-fill)" d={
    'M1.3 4a1.3 1.3 0 0 1 1.3-1.3h3.7L8.1 4.5h5.3a1.3 1.3 0 0 1 1.3 1.3v6.1a1.3 1.3 0 0 1-1.3 1.3'
    + 'H2.6a1.3 1.3 0 0 1-1.3-1.3Z'
  } />,
  text: <path d="M2 3h12M2 6h8M2 9h12M2 12h7" />,
  json: <path d={'M6 1.8c-3.9 0 .2 6.2-4.5 6.2C6.2 8 2.1 14.2 6 14.2'
    + 'M10 1.8c3.9 0-.2 6.2 4.5 6.2-4.7 0-.6 6.2-4.5 6.2'} />,
  code: <path d="M4.7 4.2 1.2 8l3.5 3.8M11.3 4.2l3.5 3.8-3.5 3.8M9.4 2 6.6 14" />,
  image: <><rect x="1.5" y="2" width="13" height="12" rx="1.6" />
    <circle cx="5" cy="5.5" r="1.25" /><path d="M2 12.5 6 9l2 1.8L11.2 7l3 3.4" /></>,
  tag: <path d="M2 9 8.4 2.2l5.3.1.3 5.2-6.4 6.8zM11.2 4.5a.65.65 0 1 0 .01 1.3.65.65 0 0 0-.01-1.3" />,
  search: <><circle cx="6.6" cy="6.6" r="5" /><path d="m10.3 10.3 4.2 4.2" /></>,
  filter: <path d="M1.3 2h13.4L9.5 8v5.7l-3-1.5V8z" />,
  back: <path d="M14 8H2m5.2-5.2L2 8l5.2 5.2" />,
  forward: <path d="M2 8h12M8.8 2.8 14 8l-5.2 5.2" />,
  moveUp: <path d="M8 14V2M2.8 7.2 8 2l5.2 5.2" />,
  moveDown: <path d="M8 2v12m-5.2-5.2L8 14l5.2-5.2" />,
  redo: <path d="m10.3 1.7 3.6 3.6L10.3 9m3.3-3.7h-8a3.7 3.7 0 0 0 0 7.4H10" />,
  accept: <path d="m1.8 8.2 4.3 4.3L14 3.8" />,
  complete: <><circle cx="8" cy="8" r="6.4" /><path d="m4.8 8.1 2.3 2.3 4.2-4.8" /></>,
  lock: <><rect x="2.7" y="6.8" width="10.6" height="7.6" rx="1.4" />
    <path d="M5 6.8V4.6a3 3 0 1 1 6 0v2.2m-3 2.9v1.9" /></>,
  save: <path d="M1.7 1.7h9.6l3 3v9.6H1.7zM5 1.7v4.1h5.5V1.7m-6 12.6V9.2h7v5.1" />,
  importFile: <path d="M8 14.5H2.5v-13h7l4 4V8M9 1.8V6h4m-1 8.5v-5m-2 2 2-2 2 2" />,
  newGroup: <path d="M5.5 3.5H14m-8.5 4H10m-4.5 4H8m-6-8h.5m-.5 4h.5m-.5 4h.5m10-2.5v5.5M10 12h5" />,
  newFolder: <path d={'M8.5 13.4H2.4a1 1 0 0 1-1-1V3.6a1 1 0 0 1 1-1h3.4l2 2h5.8a1 1 0 0 1 1 1V8'
    + 'M12.6 9.5v5m-2.5-2.5h5'} />,
  repository: <><ellipse cx="8" cy="4" rx="5.8" ry="2.3" />
    <path d="M2.2 4v8a5.8 2.3 0 0 0 11.6 0V4M2.2 8a5.8 2.3 0 0 0 11.6 0" /></>,
  warning: <><path stroke="none" fill="currentColor"
    d="M6.6 2a1.6 1.6 0 0 1 2.8 0l5.8 10a1.6 1.6 0 0 1-1.4 2.4H2.2A1.6 1.6 0 0 1 .8 12z" />
    <path stroke="#312a19" strokeWidth="1.5" d="M8 5.3v3.6m0 2.6v.1" /></>,
};

export type GitIconName = keyof typeof icons;

interface Props {
  name: GitIconName;
  className?: string;
  size?: number;
  label?: string;
}

export function GitIcon({ name, className, size = 16, label }: Props) {
  return <svg aria-hidden={label ? undefined : true} role={label ? 'img' : undefined} aria-label={label}
    focusable="false" className={className} viewBox="0 0 16 16" width={size} height={size}
    stroke="currentColor" fill="none" strokeWidth="1.1" strokeLinejoin="round" strokeLinecap="round">
    {icons[name]}
  </svg>;
}
