import { forwardRef } from 'react';
import { requireNativeComponent, StyleSheet, Text, TextInput, View, type NativeSyntheticEvent,
  type TextInputProps, type ViewProps } from 'react-native';
import { INLINE_PASTE_CHARACTERS, INLINE_PASTE_LINES } from '../../vendor/shared/chat/pastedText';
import { useThemeColor } from '../theme/store';
import { useStyles } from './styles';

type Props = Omit<TextInputProps, 'style'> & {
  compact: boolean; displayValue?: string; onSendShortcut?: () => void; onPasteAttachment?: (text: string) => void;
};

const ComposerShortcutView = requireNativeComponent<ViewProps & Pick<Props, 'onSendShortcut'> & {
  inlinePasteCharacters: number; inlinePasteLines: number;
  onLongPaste?: (event: NativeSyntheticEvent<{ text: string }>) => void;
}>('ComposerShortcut');

export const ComposerInput = forwardRef<TextInput, Props>(function ComposerInput(
  { compact, placeholder, displayValue, onSendShortcut, onPasteAttachment, ...props }, ref,
) {
  const color = useThemeColor();
  const chatStyles = useStyles();
  const hintColor = color('#999999', 'muted');
  const showHint = !(displayValue ?? props.value) && !!placeholder;
  return <ComposerShortcutView style={compact && styles.compactSpacing} onSendShortcut={onSendShortcut}
    inlinePasteCharacters={onPasteAttachment ? INLINE_PASTE_CHARACTERS : 0} inlinePasteLines={INLINE_PASTE_LINES}
    onLongPaste={onPasteAttachment && (event => onPasteAttachment(event.nativeEvent.text))}>
    <TextInput {...props} ref={ref} style={[chatStyles.input, compact && styles.compactInput]}
      placeholder={showHint ? undefined : placeholder} placeholderTextColor={hintColor}
      accessibilityHint={showHint ? placeholder : props.accessibilityHint} underlineColorAndroid="transparent" />
    {/* Multiline TextInput cannot ellipsize its placeholder on Android. */}
    {showHint && <View pointerEvents="none" accessible={false} accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.placeholder}>
      <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.hint, { color: hintColor }]}>{placeholder}</Text>
    </View>}
  </ComposerShortcutView>;
});

const styles = StyleSheet.create({
  compactInput: { height: 44, minHeight: 44, maxHeight: 44, textAlignVertical: 'center' },
  compactSpacing: { marginLeft: 40, marginRight: 88 },
  placeholder: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', paddingHorizontal: 8 },
  hint: { fontSize: 16, lineHeight: 23 },
});
