import { pageInteraction } from './pageInteraction.generated';

export const pageMenuScript = `(() => {
  if (window.__remoteAiReferenceMenu) return;
  window.__remoteAiReferenceMenu = true;
  let timer, start;
  const cancel = () => { clearTimeout(timer); start = null; };
  const command = { action: 'selectedText' };
  const selection = () => ${pageInteraction}.selectedText || '';
  const supported = e => e.isTrusted && (selection() || !e.target.closest?.('input,textarea,[contenteditable],img,a'));
  const show = (x,y) => window.ReactNativeWebView.postMessage(JSON.stringify({ browserMenu: [x,y], selectedText: selection() }));
  document.addEventListener('touchstart', e => {
    cancel();
    if (e.touches.length !== 1 || !supported(e)) return;
    const {clientX:x,clientY:y} = e.touches[0]; start = [x,y];
    timer = setTimeout(() => { if (start) show(x,y); cancel(); }, 550);
  }, {passive:true});
  document.addEventListener('touchmove', e => {
    if (start && Math.hypot(e.touches[0].clientX-start[0],e.touches[0].clientY-start[1])>8) cancel();
  }, {passive:true});
  for (const event of ['touchend','touchcancel','scroll']) document.addEventListener(event,cancel,true);
  document.addEventListener('contextmenu', e => {
    if (!supported(e)) return;
    cancel(); e.preventDefault(); show(e.clientX,e.clientY);
  });
})();`;
