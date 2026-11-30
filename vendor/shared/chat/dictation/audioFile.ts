import { MAX_AUDIO_BYTES } from './recording';

const AUDIO_TYPES: Record<string, string> = {
  webm: 'audio/webm', mp4: 'audio/mp4', m4a: 'audio/mp4', ogg: 'audio/ogg', wav: 'audio/wav',
};
export const AUDIO_FILE_ACCEPT = '.webm,.mp4,.m4a,.ogg,.wav';

/** The current client validates the actual container before forwarding an explicitly selected recording. */
export function audioFileBlob(file: File): Blob {
  if (!file.size) throw new Error('client.dictation.noAudioWasRecordedPleaseTryAgain');
  if (file.size > MAX_AUDIO_BYTES) throw new Error('client.dictation.pleaseRecordAShorterAudioClipAndTryAgain');
  const extension = file.name.split('.').at(-1)?.toLowerCase() ?? '';
  const mime = Object.hasOwn(AUDIO_TYPES, extension) ? AUDIO_TYPES[extension] : undefined;
  if (!mime) throw new Error('client.dictation.unsupportedAudioFile');
  return file.slice(0, file.size, mime);
}
