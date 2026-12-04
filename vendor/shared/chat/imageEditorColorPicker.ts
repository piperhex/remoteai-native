import type { MessageKey } from '@remoteai/i18n';

const CHANNEL_NAMES = ['client.shared.red', 'client.shared.green', 'client.shared.blue'] as const;

export function imageEditorColorPicker(label: (key: MessageKey) => string) {
  const swatch = (id: string, name: MessageKey) =>
    `<span id="${id}" role="img" aria-label="${label(name)}" title="${label(name)}"></span>`;
  return `<dialog id="color-dialog" aria-labelledby="color-title">
<div class="picker-header"><h2 id="color-title">${label('client.shared.customColor')}</h2>
<div class="picker-swatches">${swatch('color-original', 'client.imageEditor.originalColor')}
${swatch('color-preview', 'client.imageEditor.newColor')}</div></div>
<div id="color-plane">
<input type="range" id="color-saturation" aria-label="${label('client.imageEditor.saturation')}" min="0" max="100">
<input type="range" id="color-brightness" aria-label="${label('client.imageEditor.brightness')}" min="0" max="100">
<i class="picker-marker" aria-hidden="true"></i></div>
<div class="picker-sliders">
<label for="color-hue">${label('client.imageEditor.hue')}</label>
<input type="range" id="color-hue" min="0" max="360"><span id="hue-value" aria-hidden="true"></span>
<label for="color-opacity">${label('client.imageEditor.opacity')}</label>
<input type="range" id="color-opacity" min="0" max="100" value="100"><span id="opacity-value" aria-hidden="true"></span>
</div>
<div class="picker-fields"><label>HEX<input id="color-value" aria-label="${label('client.shared.hexColor')}"
 maxlength="7" spellcheck="false" autocomplete="off" autocapitalize="characters"></label>
${CHANNEL_NAMES.map((name, index) => `<label>${'RGB'[index]}<input data-channel="${index}"
 aria-label="${label(name)}" inputmode="numeric" maxlength="3" autocomplete="off"></label>`).join('')}</div>
<div class="picker-actions"><button type="button" id="color-cancel">${label('client.accounts.cancel')}</button>
<button class="primary" id="color-apply" type="button">${label('client.shared.useColor')}</button></div></dialog>`;
}

export const imageEditorColorStyles = String.raw`
#color-dialog { max-width: 360px; border-radius: 16px; container-type: inline-size; }
.picker-header, .picker-actions { display: flex; align-items: center; gap: 12px; }
.picker-header { justify-content: space-between; margin-bottom: 16px; }
.picker-header h2 { margin: 0; font-size: 1.15em; line-height: 1.4; }
.picker-swatches { display: flex; overflow: hidden; border-radius: 6px; border: 1px solid var(--border, #d2d8dd); }
#color-dialog, #custom-color { --checks: repeating-conic-gradient(#b6bac0 0% 25%, #f5f5f5 0% 50%) 0 0 / 8px 8px; }
.picker-swatches { background: var(--checks); }
#custom-color .swatch[data-custom] { background: linear-gradient(var(--chosen), var(--chosen)), var(--checks); }
.picker-swatches span { width: 22px; height: 20px; }
.picker-swatches span + span { border-inline-start: 1px solid #0002; }
#color-plane { position: relative; height: clamp(96px, 26vh, 168px); border-radius: 8px; touch-action: none;
  cursor: crosshair; background: linear-gradient(to top, #000, transparent),
    linear-gradient(to right, #fff, transparent), var(--hue-color);
  box-shadow: inset 0 0 0 1px #0001; }
#color-plane input { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
#color-plane input:focus-visible ~ .picker-marker { outline: 2px solid white; outline-offset: 2px; }
.picker-marker { position: absolute; width: 14px; height: 14px; border: 2px solid white; border-radius: 50%;
  transform: translate(-50%, -50%); box-shadow: 0 0 0 1px #0009, 0 1px 3px #0006; pointer-events: none; }
.picker-sliders { display: grid; grid-template-columns: auto minmax(36px, 1fr) 3.2em; align-items: center;
  gap: 0 8px; margin: 6px 0; font-size: .92em; }
.picker-sliders label { overflow-wrap: anywhere; }
.picker-sliders span { text-align: right; color: var(--secondary-ink, #58616b); font-variant-numeric: tabular-nums; }
.picker-sliders input { appearance: none; -webkit-appearance: none; width: 100%; min-width: 0; height: 32px;
  margin: 0; border: 0; background: transparent; cursor: pointer; touch-action: pan-y; }
#color-hue { --track: linear-gradient(90deg, red, #ff0, lime, cyan, blue, magenta, red); --thumb: var(--hue-color); }
#color-opacity { --track: linear-gradient(90deg, transparent, var(--solid)), var(--checks); --thumb: var(--solid); }
.picker-sliders input::-webkit-slider-runnable-track { height: 10px; border-radius: 99px; background: var(--track); }
.picker-sliders input::-moz-range-track { height: 10px; border-radius: 99px; background: var(--track); }
.picker-sliders input::-webkit-slider-thumb { appearance: none; -webkit-appearance: none; box-sizing: border-box;
  width: 16px; height: 16px; margin-top: -3px; border: 2px solid white; border-radius: 50%;
  background: var(--thumb); box-shadow: 0 0 0 1px #0008; }
.picker-sliders input::-moz-range-thumb { box-sizing: border-box; width: 16px; height: 16px;
  border: 2px solid white; border-radius: 50%; background: var(--thumb); box-shadow: 0 0 0 1px #0008; }
.picker-fields { display: grid; grid-template-columns: 1.65fr repeat(3, 1fr); gap: 8px; }
.picker-fields label { min-width: 0; font-size: .88em; font-weight: 600; color: var(--secondary-ink, #58616b); }
.picker-fields input { width: 100%; min-width: 0; margin-top: 4px; padding: 7px 4px; border-radius: 6px;
  border: 1px solid var(--border, #ccd3d9); background: var(--input-background, #fff); color: var(--ink);
  font-size: 1.1em; font-weight: 400; text-align: center; user-select: text; font-variant-numeric: tabular-nums; }
.picker-fields input[aria-invalid="true"] { border-color: #d24145; }
.picker-actions { justify-content: flex-end; gap: 8px; margin-top: 16px; }
.picker-actions button { min-height: max(32px, 2.4em); padding: 5px 14px; border-radius: 7px; }
#color-cancel { border: 1px solid var(--border, #ccd3d9); }
@container (max-width: 17em) {
  .picker-fields { grid-template-columns: repeat(3, 1fr); }
  .picker-fields label:first-child { grid-column: 1 / -1; }
}
@media (pointer: coarse) {
  .picker-sliders input, .picker-actions button, .picker-fields input { min-height: 44px; }
}
@media (max-height: 450px) { #color-dialog { padding: 12px 16px; } .picker-header { margin-bottom: 10px; }
  #color-plane { height: 72px; } .picker-actions { margin-top: 10px; } }
`;
