export const imageEditorTextStyles = String.raw`
#text-editor { display: contents; }
#inline-text { position: absolute; z-index: 2; display: block; margin: 0; padding: 4px;
  border: 1px dashed var(--green); border-radius: 3px; outline: none; resize: none; overflow: hidden;
  white-space: pre; overflow-wrap: normal; word-break: normal; scrollbar-width: none;
  background: var(--input-background, #ffffffeb); font-family: system-ui, sans-serif; font-weight: 600;
  user-select: text; cursor: text; touch-action: auto; }
#inline-text::-webkit-scrollbar { display: none; }
#inline-text::placeholder { color: var(--muted); font-weight: 400; }
#text-actions { display: none; }
#text-caret { display: none; position: absolute; z-index: 2; width: 2px; min-height: 14px;
  border-radius: 1px; pointer-events: none; box-shadow: 0 0 0 1px #fff, 0 0 3px 1px #0009; }
body[data-touch-text] #text-caret { display: block; }
body[data-touch-text] { display: flex; flex-direction: column; }
body[data-touch-text] > footer, body[data-touch-text] > .editor-panel { display: none; }
body[data-touch-text] #stage { flex: 1; }
body[data-touch-text] #text-editor { position: absolute; z-index: 4; display: flex; flex-direction: column;
  left: 8px; right: 8px; bottom: 8px; gap: 8px; padding: 10px; border-radius: 12px;
  background: var(--panel); box-shadow: 0 2px 12px #0002; }
body[data-touch-text] #inline-text { position: static; width: 100% !important;
  min-height: 44px; max-height: 7em; font-size: max(16px, 1em) !important; line-height: 1.4 !important;
  padding: 8px; border-style: solid; border-color: var(--outline); }
body[data-touch-text] #text-actions { display: flex; justify-content: flex-end; gap: 8px; }
body[data-touch-text] #text-actions button { min-height: 44px; min-width: 4em; }
.text-annotation { position: absolute; z-index: 1; cursor: move; touch-action: none; }
body[data-native-editor] .text-annotation { min-width: 44px; min-height: 44px; }
@media (pointer: coarse) { .text-annotation { min-width: 44px; min-height: 44px; } }
.text-annotation:hover, .text-annotation:focus-visible {
  outline: 1px dashed var(--green); outline-offset: 3px;
}
`;
