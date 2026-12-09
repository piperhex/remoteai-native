import { useEffect, useState } from 'react';
import { Keyboard, Text, TextInput, View } from 'react-native';
import { t } from '../i18n';
import { MailIcon } from './Controls';
import { useMailStyles } from './styles';

export function MailSearch({ query, total, search }: {
  query: string; total: number | null; search: (query: string) => Promise<boolean>;
}) {
  const styles = useMailStyles();
  const [text, setText] = useState(query);
  const [focused, setFocused] = useState(false);
  useEffect(() => { setText(query); }, [query]);
  function clear() {
    setText('');
    if (query) void search('');
  }
  function submit() { Keyboard.dismiss(); void search(text.trim()); }
  return <View style={styles.searchOuter}><View style={[styles.searchBox, focused && styles.focused]}>
    <MailIcon label={t('client.mail.search')} icon="search-outline" action={submit} />
    <TextInput accessibilityLabel={t('client.mail.search')} placeholder={t('client.mail.search')}
      placeholderTextColor={styles.thumb.color} value={text} onChangeText={setText} autoCapitalize="none"
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      maxLength={256} returnKeyType="search" onSubmitEditing={submit} style={styles.searchInput} />
    {(text || query) ? <MailIcon label={t('client.mail.clearSearch')} icon="close-circle-outline"
      action={clear} /> : null}
  </View>{total !== null && <Text style={styles.caption}>{t('client.mail.messageCount', { count: total })}</Text>}</View>;
}
