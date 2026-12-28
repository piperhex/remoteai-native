import { Button } from 'antd';
import { GitIcon } from '../views/GitIcon';
import type { GitCommit } from '../../remote-chat/gitTypes';
import type { ReplayStep } from '../../remote-chat/gitExtras/timeline';
import { t } from '../../localization/browserClient';

const operationLabels = {
  pick: 'client.gitTimeline.pick',
  squash: 'client.gitTimeline.squash',
  fixup: 'client.gitTimeline.fixup',
  drop: 'client.gitTimeline.drop',
} as const;

export function validReplayPlan(steps: ReplayStep[]) {
  return steps.find(step => step.operation !== 'drop')?.operation === 'pick';
}

export function ReplayEditor({ commits, steps, disabled, change }: {
  commits: GitCommit[]; steps: ReplayStep[]; disabled: boolean; change: (steps: ReplayStep[]) => void;
}) {
  const names = new Map(commits.map(row => [row.hash, row.subject]));
  const move = (index: number, direction: number) => {
    const next = steps.slice();
    const [item] = next.splice(index, 1);
    next.splice(index + direction, 0, item);
    change(next);
  };
  return <div className="git-tools-stack">
    <div className="git-tools-scroll gt-plan">
      {steps.map((step, index) => {
        const hash = step.commit.slice(0, 8);
        const subject = names.get(step.commit);
        return <div key={step.commit} className="gt-plan-row" data-operation={step.operation}>
          <div className="gt-plan-subject" title={subject}><code>{hash}</code> {subject}</div>
          <select aria-label={t('client.gitTimeline.operation', { hash })} value={step.operation} disabled={disabled}
            onChange={event => {
              const operation = event.target.value as ReplayStep['operation'];
              change(steps.map((row, slot) => slot === index ? { ...step, operation } : row));
            }}>
            {Object.entries(operationLabels).map(([key, label]) => <option key={key} value={key}>
              {t(label)}</option>)}
          </select>
          <div className="gt-plan-move">
            <Button type="text" aria-label={t('client.gitTimeline.moveUp', { hash })}
              icon={<GitIcon name="moveUp" size={15} />}
              disabled={disabled || index === 0} onClick={() => move(index, -1)} />
            <Button type="text" aria-label={t('client.gitTimeline.moveDown', { hash })}
              icon={<GitIcon name="moveDown" size={15} />}
              disabled={disabled || index === steps.length - 1} onClick={() => move(index, 1)} />
          </div>
        </div>;
      })}
    </div>
    {!validReplayPlan(steps) && <span role="alert" className="git-tools-danger git-tools-message">
      {t('client.gitTimeline.invalidPlan')}</span>}
  </div>;
}
