import Feather from '@expo/vector-icons/Feather';
import { Alert, Linking, Pressable, Text, View } from 'react-native';
import { t } from '../../i18n';
import { IndicatorScrollView } from '../../components/IndicatorScrollView';
import {
  defaultServer, hostOf, serverUrl, toggleLogin, tokenPage,
} from '../../../vendor/shared/remote-chat/gitExtras/projectForm';
import { Action, Field, Remember, useGitStyles, type Fields } from './GitProjectFields';

export function openPage(url: string) {
  void Linking.openURL(url).catch(() => Alert.alert(t('client.conversation.couldNotOpenTheLinkPleaseTryAgainShortly')));
}

function Credentials({ model }: Fields) {
  const { form, change } = model;
  const styles = useGitStyles();
  const https = form.url.trim().startsWith('https://');
  const explicit = form.method === 'explicit';
  const method = https ? 'client.gitProject.tokenMethod' : 'client.gitProject.sshMethod';
  return <View style={styles.panel}>
    <View style={[styles.row, styles.between]}>
      <Text style={styles.text}>{t(explicit ? method : 'client.gitProject.system')}</Text>
      <Action label={t(explicit ? 'client.gitProject.system' : 'client.gitProject.signIn')}
        disabled={!hostOf(form.url)} press={() => change(toggleLogin(form))} />
    </View>
    {explicit && <>
      {https ? <Field label={t('client.gitProject.username')} value={form.username} maxLength={256}
        onChangeText={username => change({ username })} /> : <>
        <Field label={t('client.gitProject.keyPath')} value={form.keyPath} maxLength={4096}
          placeholder="~/.ssh/id_ed25519" onChangeText={keyPath => change({ keyPath })} />
        <Text style={styles.muted}>{t('client.gitProject.keyHint')}</Text>
      </>}
      <Field label={t(https ? 'client.gitProject.secret' : 'client.gitProject.passphrase')}
        value={form.secret} secureTextEntry maxLength={8192} onChangeText={secret => change({ secret })} />
      {https && <Text style={styles.muted}>{t('client.gitProject.tokenHint')}</Text>}
      <Remember model={model} />
    </>}
  </View>;
}

export function UrlFields({ model }: Fields) {
  const styles = useGitStyles();
  return <>
    <Field label={t('client.gitSync.remoteUrl')} inputMode="url" value={model.form.url} maxLength={2048}
      placeholder="https://github.com/owner/repo.git" onChangeText={model.changeUrl}
      suffix={<Action label={t('client.gitProject.test')} press={model.test} disabled={!model.canTest} />} />
    {model.invalid && <Text accessibilityRole="alert" style={styles.error}>{t('client.gitSync.invalidUrl')}</Text>}
    <Credentials model={model} />
  </>;
}

export function ProviderLogin({ model }: Fields) {
  const { form, login, change } = model;
  const styles = useGitStyles();
  const server = serverUrl(form.server);
  const generate = tokenPage(form.source, form.server);
  return <>
    <Field label={t('client.gitProject.server')} maxLength={512} value={form.server} inputMode="url"
      onChangeText={server => change({ server, token: '' })} />
    {!server && !!form.server && <Text style={styles.error}>{t('client.gitProject.serverError')}</Text>}
    {form.source === 'github' && server === defaultServer.github &&
      <Action label={t('client.gitProject.githubLogin')} press={() => login(true)} />}
    <Field label={t('client.gitProject.token')} value={form.token} maxLength={8192} secureTextEntry
      onChangeText={token => change({ token })} onSubmitEditing={() => login()} />
    {!!generate && <Action label={t('client.gitProject.generate')} press={() => openPage(generate)} />}
    <Text style={styles.muted}>{t('client.gitProject.providerHint')}</Text>
  </>;
}

export function Repositories({ model }: Fields) {
  const { form, repositories, change } = model;
  const styles = useGitStyles();
  if (!form.account) return null;
  return <>
    <View style={[styles.row, styles.between]}>
      <Text style={styles.text}>{form.account.username}</Text>
      <Action label={t('client.gitProject.signOut')} press={model.logout} />
    </View>
    <Field label={t('client.gitProject.search')} value={model.search} onChangeText={model.setSearch} />
    <View style={styles.list}>
      <IndicatorScrollView nestedScrollEnabled label={t('client.gitProject.source')} thumbColor={styles.muted.color}>
        {!repositories.length && <Text style={styles.muted}>{t('client.gitProject.noRepos')}</Text>}
        {repositories.map(item => <Pressable key={item.url} accessibilityRole="button"
          style={[styles.row, styles.item, item.url === form.url && styles.selected]}
          accessibilityState={{ selected: item.url === form.url }} onPress={() => change({ url: item.url })}>
          <Text style={[styles.text, styles.grow]}>{item.name}</Text>
          {item.private && <Feather name="lock" size={14} accessibilityLabel={t('client.gitProject.private')}
            color={styles.muted.color} />}
          {item.url === form.url && <Feather name="check" size={16} color={styles.link.color} />}
        </Pressable>)}
        {form.account.more && <Action label={t('client.gitProject.more')} press={model.more} />}
      </IndicatorScrollView>
    </View>
  </>;
}
