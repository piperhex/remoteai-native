import { useEffect, type ReactNode } from 'react';
import { AppState, Keyboard, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { DictationClient } from '../../../vendor/shared/chat/dictation/client';
import { useDictation, useRecordingTimer } from '../../../vendor/shared/chat/dictation/useDictation';
import { t, displayError, useLanguage } from '../../i18n';
import { textMetrics } from '../../theme/text';
import { useThemeColor } from '../../theme/store';
import { ComposerActionButton } from '../ComposerActionButton';
import { startNativeRecording } from './recording';

interface Props {
  client: DictationClient; active: boolean; disabled: boolean; visible: boolean; children?: ReactNode;
  inline?: boolean;
  onText: (text: string) => void; onBusyChange: (busy: boolean) => void;
}

function RecordingTimer({ started, inline }: { started: number; inline?: boolean }) {
  const color = useThemeColor();
  const elapsed = useRecordingTimer(started, inline);
  return <Text style={[styles.text, { color: color('#66736b', 'muted') }]}>{elapsed}</Text>;
}

export function ComposerDictation(props: Props) {
  useLanguage();
  const color = useThemeColor();
  const state = useDictation({ ...props, record: startNativeRecording });
  const recording = state.phase === 'recording';
  const pending = state.phase === 'preparing' || state.phase === 'transcribing';
  useEffect(() => {
    const subscription = AppState.addEventListener('change', value => {
      // Some Android vendors report background while their microphone permission activity is open.
      // The recorder checks foreground again after permission and preparation complete.
      if (value === 'background' && state.phase !== 'preparing') state.cancel();
    });
    return () => subscription.remove();
  }, [state.cancel, state.phase]);
  const start = () => { Keyboard.dismiss(); state.cancel(); void state.start(); };
  const disabled = props.disabled || pending || recording;
  const textColor = { color: color('#25332b', 'ink') };
  const status = recording ? t('client.dictation.recording') : state.phase === 'preparing'
    ? t('client.dictation.preparingMicrophone') : t('client.dictation.transcribing.5e9ebc');
  return <>
    {props.inline ? <Pressable accessibilityRole="button" accessibilityLabel={t('client.dictation.voiceInput')}
      accessibilityState={{ disabled, busy: pending }} disabled={disabled} onPress={start}
      style={[styles.microphone, disabled && styles.disabled]}>
      <Feather name="mic" size={19} color={color('#718078', 'muted')} />
    </Pressable> : props.visible || pending || recording
      ? <ComposerActionButton action="voice" disabled={disabled} busy={pending} onPress={start} /> : props.children}
    <Modal visible={state.phase !== 'idle'} transparent animationType="fade" onRequestClose={state.cancel}>
      <View style={styles.overlay}>
        <View style={[styles.panel, { backgroundColor: color('#fff', 'surface'),
          borderColor: color('#dce5df', 'border') }]} accessibilityViewIsModal>
          <Text accessibilityRole={state.phase === 'error' ? 'alert' : 'text'} accessibilityLiveRegion="polite"
            style={[styles.text, textColor]}>{state.phase === 'error'
              ? displayError(state.error ?? 'client.dictation.transcriptionFailedPleaseRetry') : status}</Text>
          {recording && <RecordingTimer started={state.started ?? Date.now()} inline={props.inline} />}
          {recording && !props.inline && <Text style={[styles.text, { color: color('#66736b', 'muted') }]}>
            {t('client.dictation.clickTheMicrophoneToFinishUpTo2Minutes')}</Text>}
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" onPress={state.cancel} style={styles.action}>
              <Text style={[styles.text, textColor]}>{t('client.dictation.cancelVoiceInput')}</Text>
            </Pressable>
            {state.phase === 'error' && <>
              {state.canRetry && <Pressable accessibilityRole="button" onPress={state.retry} style={styles.action}>
                <Text style={[styles.text, textColor]}>{t('client.dictation.retryTranscription')}</Text>
              </Pressable>}
              <Pressable accessibilityRole="button" onPress={start} style={styles.action}>
                <Text style={[styles.text, textColor]}>{t('client.dictation.recordAgain')}</Text>
              </Pressable>
            </>}
            {(recording || pending) && <ComposerActionButton action="recording" disabled={pending}
              busy={pending} onPress={state.stop} />}
          </View>
        </View>
      </View>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  microphone: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: .45 },
  overlay: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', padding: 24, backgroundColor: '#0005' },
  panel: { width: '100%', maxWidth: 400, borderRadius: 20, borderWidth: 1, padding: 20, gap: 8 },
  text: { ...textMetrics(14, 22), flexShrink: 1 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  action: { paddingHorizontal: 8, paddingVertical: 8, minHeight: 44, justifyContent: 'center' },
});
