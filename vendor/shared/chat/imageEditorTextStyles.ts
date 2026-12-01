export const imageEditorTextStyles = String.raw`
#inline-text { position: absolute; z-index: 2; display: block; margin: 0; padding: 4px;
  border: 1px dashed var(--green); border-radius: 3px; outline: none; resize: none; overflow: auto;
  background: var(--input-background, #ffffffeb); font-family: system-ui, sans-serif; font-weight: 600;
  user-select: text; cursor: text; touch-action: auto; }
#inline-text::placeholder { color: var(--muted); font-weight: 400; }
.text-annotation { position: absolute; z-index: 1; cursor: move; touch-action: none; }
.text-annotation:hover, .text-annotation:focus-visible {
  outline: 1px dashed var(--green); outline-offset: 3px;
}
`;
