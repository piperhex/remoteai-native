import { randomUUID } from 'expo-crypto';
import { t } from '../i18n';
import { ImagePolicyError } from '../../vendor/shared/remote-chat/compressImage';
import { validateChatImages } from '../../vendor/shared/remote-chat/attachments';
import { useEffect, useRef, useState } from 'react';
import { draftField, useScopedDraft } from '../../vendor/shared/chat/useScopedDraft';
import { Linking } from 'react-native';
import { getPendingResultAsync, type ImagePickerResult, type ImagePickerErrorResult } from 'expo-image-picker';
import { MAX_CHAT_PHOTOS, PhotoPermissionError, preparePhoto, selectPhotos, validatePhotos,
  type ChatPhoto, type PhotoSource } from './chatPhotos';

const photoDraft = draftField<ChatPhoto[]>(() => []);

export function useChatPhotos({ threadId, sending }: { threadId: string | null; sending: boolean }) {
  const [photos, setPhotos] = useScopedDraft(threadId, photoDraft, sending);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [settingsRequired, setSettingsRequired] = useState(false);
  const picking = useRef(true);
  const mounted = useRef(true);
  const scope = useRef(threadId);
  const generation = useRef(0);

  useEffect(() => {
    if (scope.current === threadId) return;
    const creating = scope.current === null && sending;
    scope.current = threadId;
    if (creating) return;
    generation.current += 1;
    setError(''); setSettingsRequired(false);
  }, [threadId, sending]);

  const appendResult = async (result: ImagePickerResult | ImagePickerErrorResult | null, current = generation.current) => {
    if (!result || !mounted.current || current !== generation.current) return;
    if ('code' in result) throw new Error('photo-picker-failed');
    if (result.canceled) return;
    const additions: ChatPhoto[] = [];
    for (const asset of result.assets) {
      if (!mounted.current || current !== generation.current) return;
      additions.push(await preparePhoto(asset));
      validatePhotos([...photos, ...additions]);
    }
    if (mounted.current && current === generation.current) setPhotos((existing) => [...existing, ...additions]);
  };

  const fail = (failure: unknown, current: number) => {
    if (!mounted.current || current !== generation.current) return;
    setSettingsRequired(failure instanceof PhotoPermissionError && !failure.canAskAgain);
    setError((failure instanceof PhotoPermissionError || failure instanceof ImagePolicyError) ? failure.message : t("client.mobile.couldNotAddPhotosChooseFewerPhotosOrSelectThem"));
  };
  const finish = () => {
    picking.current = false;
    if (mounted.current) setBusy(false);
  };

  useEffect(() => {
    mounted.current = true;
    picking.current = true;
    setBusy(true);
    // Android may recreate the activity while the system picker or camera is open.
    const current = generation.current;
    void getPendingResultAsync().then((result) => appendResult(result, current))
      .catch((failure) => fail(failure, current)).finally(finish);
    return () => { mounted.current = false; };
  }, []);

  const pick = async (source: PhotoSource) => {
    if (picking.current) return;
    setError('');
    setSettingsRequired(false);
    if (photos.length >= MAX_CHAT_PHOTOS) {
      setError(t("client.mobile.addUpToPhotosPerMessage", { value1: MAX_CHAT_PHOTOS }));
      return;
    }
    picking.current = true;
    setBusy(true);
    const current = generation.current;
    try {
      await appendResult(await selectPhotos(source, MAX_CHAT_PHOTOS - photos.length), current);
    } catch (failure) { fail(failure, current); }
    finally { finish(); }
  };

  const addAnnotated = (dataUrl: string) => {
    if (sending || picking.current) throw new Error('Photo unavailable');
    validateChatImages([dataUrl]);
    const photo = { id: randomUUID(), uri: dataUrl, dataUrl };
    validatePhotos([...photos, photo]);
    setPhotos(existing => [...existing, photo]);
  };
  const remove = (id: string) => setPhotos((current) => current.filter((photo) => photo.id !== id));
  const replace = (original: ChatPhoto, dataUrl: string) => {
    if (sending || picking.current || !photos.includes(original)) throw new Error('photo-unavailable');
    validateChatImages([dataUrl]);
    const edited = { ...original, uri: dataUrl, dataUrl };
    validatePhotos(photos.map((photo) => photo === original ? edited : photo));
    setPhotos((current) => current.map((photo) => photo === original ? edited : photo));
    setError('');
  };
  const clearSubmitted = (submitted: ChatPhoto[]) => {
    setPhotos((current) => current.filter((photo) => !submitted.includes(photo)));
  };
  const openSettings = () => {
    void Linking.openSettings().catch(() => setError(t("client.mobile.couldNotOpenSettingsFindRemoteAiInYourPhone")));
  };
  const restore = (images: string[]) => setPhotos(images.map((dataUrl, index) => ({
    id: `queued-${index}`, uri: dataUrl, dataUrl,
  })));
  const append = (added: ChatPhoto[]) => setPhotos(existing => [...existing, ...added]);
  return { photos, addAnnotated, append, busy, error, settingsRequired, pick, remove, replace, restore,
    clearSubmitted, openSettings };
}
