const FREEZE_MS = 250;
const ACTIVE_INPUT_GAP_MS = 150;
const SAMPLE_MS = 1000;
const viewers = new WeakMap<MediaStream, Presentation>();

/** Track compositor submissions independently of WebCodecs output and generator writes. */
export class Presentation {
  private presented = 0;
  private previous?: number;
  private previousInput?: number;
  private activeSince?: number;
  private inputObserved = false;
  private maxGap = 0;
  private freezes = 0;
  private counted = false;
  private sampledAt = performance.now();
  private sampledFrames = 0;
  private fps?: number;

  constructor(private readonly dropped: () => number | undefined) {}

  input(now: number) {
    this.inputObserved = true;
    // A single refresh after idle is not evidence of a freeze. Require sustained fresh input.
    if (this.previousInput === undefined || now - this.previousInput > ACTIVE_INPUT_GAP_MS) {
      this.activeSince = now;
      this.counted = false;
    }
    this.previousInput = now;
    this.measure(now);
  }

  frame(now: number, count: number) {
    const delta = this.previous === undefined ? 1 : Math.max(1, count - this.previous);
    if (delta === 1 && this.previousInput !== undefined && now - this.previousInput <= ACTIVE_INPUT_GAP_MS) {
      this.measure(now);
    }
    this.presented += delta;
    this.previous = count;
    this.activeSince = now;
    this.counted = false;
  }

  private measure(now: number) {
    if (this.previous === undefined || this.activeSince === undefined) return;
    const gap = now - this.activeSince;
    this.maxGap = Math.max(this.maxGap, gap);
    if (gap > FREEZE_MS && !this.counted) {
      this.freezes++;
      this.counted = true;
    }
  }

  suspend() {
    this.previous = undefined;
    this.previousInput = undefined;
    this.activeSince = undefined;
    this.sampledAt = performance.now();
    this.sampledFrames = this.presented;
    this.fps = undefined;
  }

  stats(now: number) {
    const duration = now - this.sampledAt;
    if (duration >= SAMPLE_MS) {
      this.fps = (this.presented - this.sampledFrames) * SAMPLE_MS / duration;
      this.sampledAt = now;
      this.sampledFrames = this.presented;
    }
    return {
      framesPresented: this.presented, presentedFps: this.fps, presentationDrops: this.dropped(),
      activeFreezeCount: this.inputObserved ? this.freezes : undefined,
      maxActiveGapMs: this.inputObserved ? this.maxGap : undefined,
    };
  }
}

export function observeDesktopVideo(video: HTMLVideoElement, stream: MediaStream) {
  if (typeof video.requestVideoFrameCallback !== 'function') return;
  const initial = video.getVideoPlaybackQuality?.().droppedVideoFrames;
  const viewer = new Presentation(() => initial === undefined ? undefined
    : Math.max(0, video.getVideoPlaybackQuality().droppedVideoFrames - initial));
  viewers.set(stream, viewer);
  const update: VideoFrameRequestCallback = (_, metadata) => {
    if (!video.ownerDocument.hidden) viewer.frame(performance.now(), metadata.presentedFrames);
    callback = video.requestVideoFrameCallback(update);
  };
  let callback = video.requestVideoFrameCallback(update);
  const suspend = () => viewer.suspend();
  video.ownerDocument.addEventListener('visibilitychange', suspend);
  return () => {
    if (viewers.get(stream) === viewer) viewers.delete(stream);
    video.ownerDocument.removeEventListener('visibilitychange', suspend);
    video.cancelVideoFrameCallback(callback);
  };
}

export function desktopVideoInput(stream: MediaStream) {
  const viewer = viewers.get(stream);
  if (viewer && !document.hidden) viewer.input(performance.now());
}

export function desktopPresentationStats(stream: MediaStream) {
  return viewers.get(stream)?.stats(performance.now());
}
