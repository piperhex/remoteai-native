import { useEffect, useRef } from 'react';
import { ActivityIndicator, Keyboard, Text, View, type ScrollView } from 'react-native';
import { BottomSheet, type BottomSheetAction } from '../../components/BottomSheet';
import { IndicatorScrollView } from '../../components/IndicatorScrollView';
import { displayText, t, useLanguage } from '../../i18n';
import { ChatProjectPicker } from '../ChatProjectPicker';
import {
  deviceUrl, hostOf, progressText, type GitProjectProps,
} from '../../../vendor/shared/remote-chat/gitExtras/projectForm';
import { useGitProject, type GitProjectModel } from '../../../vendor/shared/remote-chat/gitExtras/useGitProject';
import { Action, Destination, Remember, useGitStyles, type Fields } from './GitProjectFields';
import { openPage, ProviderLogin, Repositories, UrlFields } from './GitProjectLogin';

const GIT_PROJECT_SHEET_WIDTH = 540;

function Modes({ model }: Fields) {
  const styles = useGitStyles();
  return <>
    <View style={styles.tabs}>
      <Action label={t('client.gitSync.clone')} expand selected={model.clone}
        press={() => model.change({ mode: 'clone' })} />
      <Action label={t('client.gitProject.empty')} expand selected={!model.clone}
        press={() => model.change({ mode: 'init' })} />
    </View>
    {model.clone && <View style={styles.row}>
      {(['url', 'github', 'gitlab'] as const).map((item, index) => <Action key={item}
        label={[t('client.gitSync.remoteUrl'), 'GitHub', 'GitLab'][index]} expand
        selected={model.form.source === item} press={() => model.source(item)} />)}
    </View>}
  </>;
}

function Feedback({ model }: Fields) {
  const styles = useGitStyles();
  const { job, verified, created, clone, form } = model;
  const { running, error, trust } = job;
  if (running?.interruption) return <Text accessibilityRole="alert" style={styles.error}>
    {t(running.interruption)}</Text>;
  if (running?.progress.code && !running.cancelling) return <View style={styles.panel}>
    <Text style={styles.text}>
      {t(running.manual ? 'client.gitProject.githubLogin' : 'client.gitProject.deviceHint')}</Text>
    <Text style={styles.code} selectable>{running.progress.code}</Text>
    <Action label={t('client.gitProject.authorize')} press={() => openPage(deviceUrl)} />
  </View>;
  if (running) return <View style={styles.row}>
    <ActivityIndicator color={styles.link.color} />
    <Text accessibilityLiveRegion="polite" style={styles.text}>{running.cancelling
      ? t('client.gitProject.stopping') : progressText(t, running.progress, running.action)}</Text>
  </View>;
  if (trust) return <View style={styles.panel}>
    <Text style={styles.text}>{t('client.gitProject.trustTitle')}</Text>
    <Text style={styles.muted}>{t('client.gitProject.trustHint', { host: hostOf(form.url) })}</Text>
    <Text style={styles.text} selectable>{trust}</Text>
  </View>;
  if (created) return <>
    {created.partial && <Text style={styles.error}>{t('client.gitProject.partial')}</Text>}
    {created.saveFailed && <Text style={styles.error}>{t('client.gitProject.saveFailed')}</Text>}
  </>;
  if (error) return <Text accessibilityRole="alert"
    style={job.cancelled ? styles.muted : styles.error}>{displayText(error)}</Text>;
  return verified && clone ? <Text style={styles.link}>{t('client.gitProject.success')}</Text> : null;
}

function actions(model: GitProjectModel, close: () => void): BottomSheetAction[] {
  const { job, needsLogin, canLogin, clone, ready, submit } = model;
  if (model.created) return [{ label: t('client.gitProject.open'), onPress: model.open, tone: 'primary' }];
  const cancel = { label: t('client.accounts.cancel'), onPress: close };
  if (job.running) {
    const stop = { ...cancel, disabled: !job.connected || job.running.cancelling, onPress: job.cancel };
    if (!job.running.manual) return [stop];
    return [stop, { label: t('client.accounts.refreshStatus'), tone: 'primary',
      disabled: !job.connected || job.running.refreshing, onPress: job.refresh }];
  }
  if (job.trust) return [
    { ...cancel, onPress: job.clear },
    { label: t('client.gitProject.trust'), tone: 'primary', onPress: job.confirm },
  ];
  return [cancel, {
    label: needsLogin ? t('client.gitProject.signIn') : t(clone ? 'client.gitSync.clone' : 'client.gitSync.init'),
    tone: 'primary', disabled: needsLogin ? !canLogin : !ready, onPress: needsLogin ? () => model.login() : submit,
  }];
}

export function GitProjectSheet(props: GitProjectProps) {
  useLanguage();
  const model = useGitProject(props);
  const { job, form } = model;
  const styles = useGitStyles();
  const scroll = useRef<ScrollView>(null);
  const locked = job.busy || !!job.trust || !!model.created;
  useEffect(() => {
    if (locked) Keyboard.dismiss();
    if (!locked && !job.error && !model.verified) return;
    const frame = requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: true }));
    return () => cancelAnimationFrame(frame);
  }, [locked, job.error, job.trust, job.running?.progress.code, job.running?.interruption, model.verified]);
  if (model.browsing) return <ChatProjectPicker {...props} cwd={model.browseFrom}
    title={t('client.gitProject.browse')} close={() => model.browse(false)}
    choose={project => model.choose(project.cwd)} />;
  const title = t('client.gitProject.new');
  return <BottomSheet visible fullWidthContent tall maxWidth={GIT_PROJECT_SHEET_WIDTH}
    title={title} onClose={props.close} dismissible={!job.busy} actions={actions(model, props.close)}>
    <IndicatorScrollView nestedScrollEnabled label={title} thumbColor={styles.muted.color} scrollRef={scroll}>
      <View style={styles.form}>
        <View style={styles.column} pointerEvents={locked ? 'none' : 'auto'}
          accessibilityElementsHidden={locked} importantForAccessibility={locked ? 'no-hide-descendants' : 'auto'}>
          <Modes model={model} />
          {model.clone && !model.hosted && <UrlFields model={model} />}
          {model.needsLogin && <ProviderLogin model={model} />}
          {model.hosted && !!form.account && <Repositories model={model} />}
          {!model.needsLogin && <Destination model={model} />}
          {model.hosted && !!form.account && <Remember model={model} />}
        </View>
        <Feedback model={model} />
      </View>
    </IndicatorScrollView>
  </BottomSheet>;
}
