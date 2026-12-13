import { toByteArray } from 'base64-js';
import { audioBase64, type Recording } from '../chat/dictation/recording';
import type { MapController } from './controller';

type Capture = (signal: AbortSignal) => Promise<Recording>;
type VoiceState = 'recording' | 'audioSaved' | 'audioError';

/** Record only while the voice dialog is open. Cancelling while permission is pending also releases the mic. */
export class MapVoice {
  private capture?: AbortController;
  private recording?: Recording;

  constructor(private controller: MapController, private startCapture: Capture,
    private notify: (state: VoiceState) => void) {}

  async start(id: string) {
    if (!this.controller.topic(id) || this.capture) return;
    const capture = new AbortController();
    this.capture = capture;
    try {
      const recording = await this.startCapture(capture.signal);
      if (capture.signal.aborted) return recording.cancel();
      this.recording = recording;
      this.notify('recording');
      const blob = await recording.result;
      const bytes = toByteArray(await audioBase64(blob));
      if (capture.signal.aborted) return;
      const mime = blob.type.split(';')[0];
      const extension = mime === 'audio/mp4' ? 'm4a' : mime === 'audio/ogg' ? 'ogg' : 'webm';
      const name = 'Audio-' + new Date().toISOString().replace(/[:.]/g, '-') + '.' + extension;
      await this.controller.attach(id, { name, mime, size: bytes.length }, bytes);
      if (!capture.signal.aborted) this.notify('audioSaved');
    } catch (error) {
      if (capture.signal.aborted) return;
      this.notify('audioError');
      if (error instanceof Error && ['client.mindMap.limit', 'client.mindMap.attachmentLimit'].includes(error.message)) {
        this.controller.report(error);
      }
    } finally {
      if (this.capture === capture) {
        this.capture = undefined;
        this.recording = undefined;
      }
    }
  }

  stop() { this.recording?.stop(); }

  cancel() {
    this.capture?.abort();
    this.recording?.cancel();
    this.capture = undefined;
    this.recording = undefined;
  }
}
