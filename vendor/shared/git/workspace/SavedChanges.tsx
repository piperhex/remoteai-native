import { Button } from 'antd';
import { GitIcon } from '../views/GitIcon';
import { useState } from 'react';
import { getLocale, t } from '../../localization/browserClient';
import { Feedback, Refresh } from './Controls';
import { label, useQuery } from './model';
import { isShelf, SavedDetail, SaveSelection, type SaveKind, type SaveProps } from './Saves';

interface Props extends SaveProps {
  kind: SaveKind;
  back: () => void;
}

/** Keep the saved item and its file selection tied to the repository and immutable save ID. */
export function SavedChanges(props: Props) {
  const { kind, read, disabled, selected } = props;
  const [chosen, setChosen] = useState<string>();
  const [creating, setCreating] = useState(false);
  const list = useQuery(read, { action: 'saves' }, 'saves');
  const shelf = kind === 'shelf';
  const saves = list.data?.saves.filter(item => isShelf(item) === shelf) ?? [];
  const active = saves.find(item => item.id === chosen) ?? saves[0];
  const createLabel = t(shelf ? 'client.gitStaging.shelveSelected' : 'client.gitStaging.stashSelected');
  const refresh = () => { setCreating(false); setChosen(undefined); list.refresh(); };
  return <>
    <div className="git-saved-toolbar">
      {creating ? <Button type="text" icon={<GitIcon name="back" />} disabled={disabled}
        onClick={() => setCreating(false)}>{label('back')}</Button> : <>
        <Refresh refresh={refresh} loading={list.loading || disabled} />
        <Button type="text" icon={<GitIcon name="add" />} disabled={disabled}
          onClick={() => setCreating(true)}>{createLabel}</Button>
      </>}
    </div>
    {creating ? <div className="git-tools-scroll git-saved-content">
      <SaveSelection {...props} complete={refresh} />
      {!selected.length && <Button type="link" icon={<GitIcon name="back" />}
        onClick={props.back}>{t('client.gitStaging.commit')}</Button>}
    </div> : <>
      <Feedback {...list} retry={refresh} />
      {!!list.data && !active && <p className="git-notice">
        {t(shelf ? 'client.gitStaging.emptyShelf' : 'client.gitStaging.emptyStash')}</p>}
      {active && <>
        <div className="git-tools-scroll git-saved-list">
          {saves.map((item, index) => <button key={item.id + index} type="button" title={item.name}
            aria-pressed={item.id === active.id} disabled={disabled} onClick={() => setChosen(item.id)}>
            <GitIcon name={shelf ? 'shelve' : 'tag'} /><span>{item.name}</span>
            <time dateTime={item.date}>{new Date(item.date).toLocaleString(getLocale(), {
              dateStyle: 'short', timeStyle: 'short',
            })}</time>
            {item.pinned && <small>{label('pinned')}</small>}
          </button>)}
        </div>
        <div className="git-tools-scroll git-saved-content">
          <SavedDetail {...props} key={active.id} save={active} inline close={refresh} />
        </div>
      </>}
    </>}
  </>;
}
