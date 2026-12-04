export const imageEditorDesktopStyles = String.raw`
body[data-desktop-editor] {
  --control-size: max(34px, 2.7em);
  --group-gap: 1.35em;
  --control-face: var(--button-background, #f0f4f6);
  display: grid; grid-template: minmax(0, 1fr) auto / minmax(0, 1fr);
  gap: 12px; padding: 14px; background: var(--panel);
  font-family: var(--editor-font-family, system-ui, sans-serif);
  font-size: var(--editor-font-size, 14px); line-height: var(--editor-line-height, 1.5);
}
body[data-desktop-editor] dialog h2 {
  font-size: var(--editor-title-size, 16px); line-height: var(--editor-title-line-height, 1.5);
}
body[data-desktop-editor] #stage {
  padding: 16px; border-radius: 14px; background: var(--stage-background, #edf3f6); isolation: isolate;
}
body[data-desktop-editor] #canvas { border-radius: 10px; }
#mosaic-cursor { display: none; position: absolute; z-index: 2; pointer-events: none; transform: translate(-50%, -50%);
  width: var(--diameter); height: var(--diameter); border-radius: 50%; box-shadow: inset 0 0 0 1px #fff, 0 0 0 1px #222; }
#stage.show-mosaic-cursor, #stage.show-mosaic-cursor #canvas { cursor: none; }
.show-mosaic-cursor #mosaic-cursor { display: block; }
.editor-panel {
  display: flex; flex-wrap: wrap; justify-content: center; align-items: center;
  gap: 6px var(--group-gap); min-width: 0; max-height: calc(100vh - 120px); overflow: auto; padding: 4px 0;
}
.editor-panel section { min-width: 0; max-width: 100%; }
.editor-panel #tools, .editor-panel #colors, .viewport-controls, .history, .editor-actions, .zoom-controls,
.stroke-slider { display: flex; align-items: center; justify-content: center; gap: 4px; }
.editor-panel #tools, .editor-panel #colors { flex-wrap: wrap; }
.editor-panel section + section, .viewport-controls, .editor-panel .history, .editor-actions { position: relative; }
.editor-panel section + section::before, .viewport-controls::before,
.editor-panel .history::before, .editor-actions::before {
  content: ''; position: absolute; left: calc(var(--group-gap) / -2); top: 15%; height: 70%;
  border-left: 1px solid var(--border, #e1e6ea);
}
.editor-panel button, .stroke-slider label {
  display: inline-flex; justify-content: center; align-items: center; flex: none;
  width: var(--control-size); min-height: var(--control-size); padding: 0; border-radius: 10px;
  font-size: inherit;
}
.editor-panel button svg, .stroke-slider svg { width: 1.5em; height: 1.5em; }
.editor-panel .tool, .viewport-controls > button, .zoom-controls, .stroke-slider label {
  background: var(--control-face);
}
.editor-panel .tool[aria-pressed="true"] { background: var(--selected); }
.editor-panel .tool span, .editor-panel #notice[data-error="false"] {
  position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap;
}
.editor-panel #colors { background: transparent; padding: 0; gap: 1px; }
.editor-panel .color { width: max(25px, 1.95em); }
.editor-panel .swatch { width: 1.45em; height: 1.45em; }
.editor-panel [data-color="#ffffff"] .swatch { border: 1px solid var(--border, #d8dde2); }
.editor-panel .swatch::after { inset: -4px; }
.editor-panel #widths { display: none; }
.stroke-slider { gap: 8px; position: relative; }
.stroke-slider label { cursor: pointer; }
#stroke-width { width: 6em; height: 6px; margin: 0; appearance: none; border-radius: 8px;
  background: linear-gradient(to right,
    var(--green) var(--fill, 13.04%), var(--slider-track, #e1e7eb) var(--fill, 13.04%)); cursor: pointer; }
#stroke-width::-webkit-slider-thumb { appearance: none; width: 16px; height: 16px;
  border: 0; border-radius: 50%; background: var(--green); }
#stroke-width::-moz-range-thumb { width: 16px; height: 16px;
  border: 0; border-radius: 50%; background: var(--green); }
#stroke-width-value {
  display: none; position: absolute; left: 0; width: var(--control-size); text-align: center;
  background: var(--control-face); font-variant-numeric: tabular-nums; pointer-events: none;
}
.stroke-slider:hover #stroke-width-value, .stroke-slider:focus-within #stroke-width-value { display: block; }
.editor-commands { display: contents; }
.zoom-controls { gap: 0; border-radius: 999px; }
.zoom-controls button { width: 2em; border-radius: inherit; }
#zoom-value { min-width: 3.4em; text-align: center; font-variant-numeric: tabular-nums; }
#pan[aria-pressed="true"] { background: var(--selected); color: var(--selected-ink, var(--green)); }
.editor-panel .history { gap: 0; }
.editor-actions button { width: calc(var(--control-size) * 1.18); }
.editor-panel #cancel { color: var(--ink); background: var(--control-face); }
.editor-panel button:enabled:hover { box-shadow: inset 0 0 0 1px var(--outline); }
.editor-panel #notice:not([data-error="false"]) {
  position: fixed; z-index: 3; top: 20px; left: 50%; transform: translateX(-50%);
  width: max-content; max-width: min(400px, 90%); margin: 0; padding: 6px 12px; border-radius: 8px;
  background: var(--panel); color: var(--ink); font-size: var(--editor-small-size, 12px);
}
@media (max-width: 600px), (max-height: 450px) {
  body[data-desktop-editor] { --group-gap: 12px; gap: 6px; padding: 8px; }
  body[data-desktop-editor] #stage { padding: 2px; }
}
`;
