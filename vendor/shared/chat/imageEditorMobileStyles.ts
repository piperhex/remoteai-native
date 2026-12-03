const compactControls = (scope: string) => String.raw`
${scope} .tool { min-height: 44px; width: auto; padding: 8px 2px; gap: 0; }
${scope} .width-label { display: none; }
${scope} .tool span { position: absolute; width: 1px; height: 1px; padding: 0;
  overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
${scope} #tools { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px; }
${scope} #tools .tool { flex: 0 0 max(44px, calc((100% - 24px) / 7)); }
${scope} .tool svg { width: 1.8em; height: 1.8em; }
${scope} #widths { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); flex: 1; }
${scope} .width { width: 100%; min-height: 44px; }
${scope} #redo { display: none !important; }
${scope} #cancel, ${scope} #reset, ${scope} #undo, ${scope} #crop, ${scope} #done {
  min-width: 0; width: auto; min-height: 44px; padding: 6px 0; gap: 6px; border-radius: 0;
  font-size: inherit; font-weight: 400; justify-self: stretch;
  background: transparent; color: var(--secondary-ink, #757c84);
}
${scope} #done { color: var(--selected-ink, var(--green)); }
${scope} #cancel svg, ${scope} #reset svg, ${scope} #undo svg, ${scope} #crop svg, ${scope} #done svg {
  width: 1.6em; height: 1.6em;
}
${scope} #notice { display: none; }
${scope} #notice[data-error="true"] { display: block; position: fixed; z-index: 3;
  top: 8px; left: 50%; transform: translateX(-50%); width: calc(100% - 32px); max-width: 400px;
  margin: 0; padding: 8px; border-radius: 8px; color: var(--ink); background: var(--panel); }
`;

export const imageEditorMobileStyles = String.raw`
.icon-label { position: absolute; width: 1px; height: 1px; padding: 0;
  overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
${compactControls('body[data-native-editor]')}
body[data-native-editor] footer { gap: 8px; }
body[data-native-editor] .bottom { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px; margin: 0; padding: 0; border: 0; }
@media (min-width: 720px), (min-width: 560px) and (max-height: 500px) {
  body[data-native-editor] { grid-template-rows: minmax(0, 1fr); }
}
@media (pointer: coarse) and (max-width: 719px), (pointer: coarse) and (max-width: 899px) and (max-height: 500px) {
  ${compactControls('body[data-desktop-editor]')}
  body[data-desktop-editor] { padding: 0; gap: 0; }
  body[data-desktop-editor] .editor-panel {
    display: flex; flex-flow: column nowrap; align-items: stretch; justify-content: start;
    gap: 8px; max-height: calc(100vh - 88px); padding: 10px;
  }
  .editor-panel section::before, .editor-panel .history::before, .editor-actions::before { display: none; }
  body[data-desktop-editor] .stroke-slider, body[data-desktop-editor] [data-tool="circle"] { display: none; }
  body[data-desktop-editor] #colors { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr));
    padding: 3px 6px; background: var(--surface); }
  body[data-desktop-editor] .color { width: 100%; min-height: 44px; }
  body[data-desktop-editor] .viewport-controls { display: none; }
  body[data-desktop-editor] .editor-commands {
    display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); max-width: none;
    gap: 8px; margin: 0; padding: 0; border: 0;
  }
  body[data-desktop-editor] .history, body[data-desktop-editor] .editor-actions { display: contents; }
  body[data-desktop-editor] #cancel { order: 0; }
  body[data-desktop-editor] #reset { order: 1; }
  body[data-desktop-editor] #undo { order: 2; }
  body[data-desktop-editor] #crop { order: 3; display: inline-flex; }
  body[data-desktop-editor] #done { order: 4; }
}
@media (pointer: coarse) and (min-width: 480px) and (max-width: 899px) and (max-height: 500px) {
  body[data-desktop-editor] { grid-template: minmax(0, 1fr) / minmax(0, 1fr) minmax(250px, 43%); }
  body[data-desktop-editor] .editor-panel { max-height: 100%; justify-content: safe center; }
}
`;
