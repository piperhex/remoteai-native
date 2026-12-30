import { Tooltip } from 'antd';
import type { GitCommit, GitDecoration } from '../../remote-chat/gitTypes';
import { GitIcon } from '../views/GitIcon';
import { logReferences } from './logReferences';
import type { LogOptions } from './logOptions';

function Icons({ kinds }: { kinds: GitDecoration['kind'][] }) {
  return <span className="gt-ref-icons" aria-hidden>
    {kinds.map((kind, index) => index === kinds.length - 1
      ? <GitIcon key={index} name="tag" className={'gt-ref-' + kind} />
      : <svg key={index} className={'gt-ref-' + kind} viewBox="0 0 6 16">
        <path d="M7.5 2.5 1.5 9l5 5" fill="none" stroke="currentColor" strokeWidth="1.15" />
      </svg>)}
  </span>;
}

function ReferenceList({ refs }: { refs: GitDecoration[] }) {
  return <span className="gt-ref-list">
    {refs.map(({ kind, name }) => <span key={kind + name}>
      <Icons kinds={[kind]} />
      {kind === 'head' && name !== 'HEAD' ? 'HEAD → ' + name : name}
    </span>)}
  </span>;
}

export function HistoryReferences({ commit, remotes, options }: {
  commit: GitCommit; remotes: string[]; options: LogOptions;
}) {
  if (!commit.repositoryPath && !commit.refs.length && !commit.decorations?.length) return null;
  const { refs, labels } = logReferences(commit, remotes, options);
  if (!commit.repositoryPath && !refs.length) return null;
  return <span className="git-refs" data-left={options.refsLeft}>
    {commit.repositoryPath && <em title={commit.repositoryPath}>{commit.repositoryPath}</em>}
    {refs.length > 0 && <Tooltip title={<ReferenceList refs={refs} />} mouseEnterDelay={.3} placement="bottom"
      trigger={['hover', 'click']} styles={{ root: {
        maxWidth: 'min(400px, calc(100vw - 24px))',
      }, body: { padding: 0 } }}>
      <span className="gt-ref-labels" aria-label={commit.refs.join(', ')} data-compact={options.compactRefs}
        onClick={event => {
          // On a touch screen the first tap is the only way to reveal the full list.
          if ('pointerType' in event.nativeEvent && event.nativeEvent.pointerType === 'touch') event.stopPropagation();
        }}>
        {labels.map(({ name, icons }, index) => <em key={index}>
          <Icons kinds={icons} />
          {name && <span>{name}</span>}
        </em>)}
      </span>
    </Tooltip>}
  </span>;
}
