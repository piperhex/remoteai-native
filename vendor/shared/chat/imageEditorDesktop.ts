import type { MessageKey } from '@remoteai/i18n';
import { imageEditorColors, imageEditorTools, imageEditorWidths } from './imageEditorControls';
import { imageEditorIcon, type ImageEditorIcon } from './imageEditorIcons';
import { imageEditorCropButton, imageEditorCropControls } from './imageEditorCropControls';
import { imageEditorTextControls } from './imageEditorTextControls';

export function imageEditorDesktop(label: (key: MessageKey) => string) {
  const iconButton = (id: string, icon: ImageEditorIcon, name: MessageKey, attributes = '') =>
    `<button id="${id}" aria-label="${label(name)}" title="${label(name)}" ${attributes}>${imageEditorIcon(icon)}
</button>`;
  return `<main id="stage"><canvas id="canvas"
aria-label="${label('client.shared.imageAnnotationCanvas')}"></canvas>
<span id="mosaic-cursor" aria-hidden="true"></span>
${imageEditorTextControls(label)}${imageEditorCropControls(label)}</main>
<aside class="editor-panel" aria-label="${label('client.shared.annotationTools')}">
<section>${imageEditorTools(label, true)}</section>
<section>${imageEditorColors(label)}</section>
<section class="stroke-section">
<div class="stroke-slider"><label id="width-label" for="stroke-width" title="${label('client.shared.strokeWidth')}">
${imageEditorIcon('stroke')}<span class="icon-label">${label('client.shared.strokeWidth')}</span></label>
<input id="stroke-width" type="range" min="1" max="24" value="4">
<output id="stroke-width-value" for="stroke-width">4 px</output></div>${imageEditorWidths(label, true)}</section>
<div class="editor-commands">
<div class="viewport-controls">
<div class="zoom-controls">${iconButton('zoom-out', 'minus', 'client.shared.zoomOut')}
<output id="zoom-value" aria-label="${label('client.shared.zoomLevel')}">100%</output>
${iconButton('zoom-in', 'plus', 'client.shared.zoomIn')}</div>
${iconButton('fit', 'fit', 'client.shared.fitToCanvas')}
${iconButton('pan', 'pan', 'client.shared.panImage', 'aria-pressed="false"')}</div>
<div class="history">${iconButton('undo', 'undo', 'client.projectBrowser.undo',
    'aria-keyshortcuts="Control+z Meta+z" disabled')}
${iconButton('redo', 'redo', 'client.projectBrowser.redo', 'disabled')}
${imageEditorCropButton(label)}
${iconButton('reset', 'reset', 'client.shared.reset', 'disabled')}</div>
<div class="editor-actions">${iconButton('cancel', 'cancel', 'client.accounts.cancel')}
${iconButton('done', 'done', 'client.shared.done', 'disabled')}</div></div>
<p id="notice" role="status">${label('client.chat.loadingImage')}</p></aside>`;
}
