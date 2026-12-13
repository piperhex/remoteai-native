import type { MapController } from './controller';

const parallelDownloads = 3;
interface Download { file: MapController; start(): void }

/** A click reuses its preview request and moves it in front of any previews that have not started. */
export class MapDownloads {
  private waiting: Download[] = [];
  private requests = new Map<MapController, Promise<void>>();
  private running = 0;

  fetch(file: MapController, opening = false) {
    const pending = this.requests.get(file);
    if (pending) {
      if (opening) this.prioritize(file);
      return pending;
    }
    const ready = new Promise<void>(start => {
      if (opening) this.waiting.unshift({ file, start });
      else this.waiting.push({ file, start });
    });
    const request = ready.then(() => file.sync(false)).finally(() => {
      this.requests.delete(file);
      this.running--;
      this.next();
    });
    this.requests.set(file, request);
    this.next();
    return request;
  }

  private prioritize(file: MapController) {
    const index = this.waiting.findIndex(item => item.file === file);
    if (index > 0) this.waiting.unshift(...this.waiting.splice(index, 1));
  }

  private next() {
    if (this.running >= parallelDownloads) return;
    const task = this.waiting.shift();
    if (!task) return;
    this.running++;
    task.start();
  }
}
