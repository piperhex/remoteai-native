import type { MessageKey } from '@remoteai/i18n';
import { imageEditorIcon } from './imageEditorIcons';

export function imageEditorCropButton(label: (key: MessageKey) => string) {
  return `<button id="crop" aria-label="${label('client.imageEditor.crop')}" title="${label('client.imageEditor.crop')}"
aria-pressed="false" disabled>
${imageEditorIcon('crop')}<span class="icon-label">${label('client.imageEditor.crop')}</span></button>`;
}

export function imageEditorCropControls(label: (key: MessageKey) => string) {
  const handles: [string, MessageKey][] = [
    ['n', 'client.imageEditor.cropTop'], ['s', 'client.imageEditor.cropBottom'],
    ['w', 'client.imageEditor.cropLeft'], ['e', 'client.imageEditor.cropRight'],
    ['nw', 'client.imageEditor.cropTopLeft'], ['ne', 'client.imageEditor.cropTopRight'],
    ['sw', 'client.imageEditor.cropBottomLeft'], ['se', 'client.imageEditor.cropBottomRight'],
  ];
  return `<div id="crop-overlay" hidden>
${['top', 'right', 'bottom', 'left'].map(edge => `<div class="crop-shade" data-shade="${edge}"></div>`).join('')}
<div id="crop-selection" role="group" aria-label="${label('client.imageEditor.cropRegion')}">
<button id="crop-move" aria-label="${label('client.imageEditor.cropRegion')}"></button>
${handles.map(([direction, name]) => `<button class="crop-handle" data-crop-handle="${direction}"
aria-label="${label(name)}"><i></i></button>`).join('')}</div></div>
<button id="crop-apply" aria-label="${label('client.imageEditor.applyCrop')}" hidden>
${imageEditorIcon('done')}</button>`;
}
