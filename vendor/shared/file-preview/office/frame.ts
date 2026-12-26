export interface OfficePage {
  count: number;
  width: number;
  show: (page: number) => Promise<void>;
}

type OpenOfficeFile = (bytes: ArrayBuffer, paper: HTMLElement, turn: (step: -1 | 1) => void) => Promise<OfficePage>;

/** A single private port carries only a document and viewport controls. */
export function receiveOfficeFile(open: OpenOfficeFile) {
  const receive = async (event: MessageEvent) => {
    if (event.source !== parent || event.data?.type !== 'office-file' || !event.ports[0]) return;
    window.removeEventListener('message', receive);
    const port = event.ports[0];
    port.postMessage({ opening: true });
    const paper = document.getElementById('paper')!;
    const surface = document.getElementById('surface')!;
    try {
      const viewer = await open(event.data.bytes, paper, step => port.postMessage({ step }));
      let zoom = 1;
      let page = 1;
      const layout = () => {
        const scale = Math.min(1, document.documentElement.clientWidth / viewer.width) * zoom;
        paper.style.transform = `scale(${scale})`;
        surface.style.width = `${Math.ceil(viewer.width * scale)}px`;
        surface.style.height = `${Math.ceil(paper.offsetHeight * scale)}px`;
      };
      const resize = new ResizeObserver(layout);
      resize.observe(paper);
      window.addEventListener('resize', layout);
      layout();
      port.onmessage = async ({ data }) => {
        try {
          zoom = Math.max(0.5, Math.min(3, Number(data.zoom) || 1));
          if (Number.isInteger(data.page) && data.page !== page && data.page > 0 && data.page <= viewer.count) {
            page = data.page;
            await viewer.show(page);
            window.scrollTo(0, 0);
          }
          layout();
          port.postMessage({ page, count: viewer.count });
        } catch { port.postMessage({ failed: true }); }
      };
      port.postMessage({ page, count: viewer.count });
    } catch { port.postMessage({ failed: true }); }
  };
  window.addEventListener('message', receive);
  // Keep hyperlinks and other interactive content static, including keyboard activation.
  for (const name of ['click', 'auxclick', 'submit', 'dragstart']) {
    document.addEventListener(name, event => { event.preventDefault(); event.stopImmediatePropagation(); }, true);
  }
}
