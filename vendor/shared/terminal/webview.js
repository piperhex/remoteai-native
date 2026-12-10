/* Bundled locally with xterm; terminal output is data and never becomes HTML. */
function applyAppearance(mode) {
  const dark = mode === 'dark';
  const appearance = remoteTerminalAppearance.terminalAppearance(dark);
  const root = document.documentElement;
  root.dataset.theme = dark ? 'dark' : 'light';
  root.style.colorScheme = root.dataset.theme;
  for (const [name, value] of Object.entries(appearance.variables)) root.style.setProperty(name, value);
  return appearance.theme;
}
const terminal = new Terminal({ cursorBlink: true, fontSize: 14, scrollback: 5000,
  theme: applyAppearance(document.documentElement.dataset.theme) });
const fit = new FitAddon.FitAddon();
const grid = remoteTerminalGrid.createTerminalGrid(terminal);
terminal.loadAddon(fit);
const viewport = document.getElementById('viewport');
const container = document.getElementById('terminal');
terminal.open(container);
attachTerminalTouch(terminal, viewport);
// A wide PTY preserves long lines for horizontal panning, within the host's size limit.
const WIDE_COLUMNS = 500;
let wrap = true;
const send = message => window.ReactNativeWebView.postMessage(JSON.stringify(message));
let unbindPaths;
terminal.onData(data => send({ type: 'input', data }));
window.remoteTerminal = event => {
  if (event.type === 'reset') grid.reset();
  if (event.type === 'grid') grid.apply(event.size);
  if (event.type === 'connection') terminal.options.disableStdin = !event.connected;
  if (event.type === 'output') terminal.write(new Uint8Array(event.data));
  if (event.type === 'exit') { grid.finish(); terminal.options.disableStdin = true; }
  if (event.type === 'display') {
    unbindPaths?.();
    unbindPaths = event.pathLinks
      ? remoteTerminalPaths.bindTerminalPathLinks(terminal, path => send({ type: 'path', path })) : undefined;
    if (event.theme === 'dark' || event.theme === 'light') terminal.options.theme = applyAppearance(event.theme);
    wrap = event.wrap;
    document.querySelector('nav').hidden = event.shortcuts === false;
    fitTerminal();
  }
  if (event.type === 'key') { send({ type: 'input', data: event.data }); terminal.focus(); }
};
for (const button of document.querySelectorAll('[data-key]')) {
  button.addEventListener('pointerdown', event => event.preventDefault());
  button.addEventListener('click', () => {
    send({ type: 'input', data: JSON.parse(button.dataset.key) });
    terminal.focus();
  });
}
let frame = 0;
const fitTerminal = () => {
  if (wrap) {
    container.style.width = '100%';
    viewport.scrollLeft = 0;
  } else {
    const cellWidth = terminal.element.querySelector('.xterm-screen').getBoundingClientRect().width / terminal.cols;
    const scrollbarWidth = terminal.element.querySelector('.scrollbar.vertical').getBoundingClientRect().width;
    container.style.width = `${Math.ceil(WIDE_COLUMNS * cellWidth + scrollbarWidth)}px`;
  }
  const dimensions = fit.proposeDimensions();
  if (!dimensions) return;
  const size = grid.fit({ cols: wrap ? dimensions.cols : WIDE_COLUMNS, rows: dimensions.rows });
  if (size) send({ type: 'resize', ...size });
};
const resize = () => {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(fitTerminal);
};
new ResizeObserver(resize).observe(viewport);
document.fonts.ready.then(resize);
requestAnimationFrame(() => {
  fitTerminal();
  send({ type: 'ready', cols: terminal.cols, rows: terminal.rows });
});
