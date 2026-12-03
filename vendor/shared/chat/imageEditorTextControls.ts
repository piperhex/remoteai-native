import type { MessageKey } from '@remoteai/i18n';

export function imageEditorTextControls(label: (key: MessageKey) => string) {
  return `<span id="text-caret" aria-hidden="true"></span>
<div id="text-editor" hidden>
<textarea id="inline-text" aria-label="${label('client.shared.annotationText')}"
  placeholder="${label('client.shared.enterYourAnnotation')}" maxlength="200" rows="1" wrap="off"
  enterkeyhint="enter" spellcheck="false"></textarea>
<div id="text-actions">
<button id="text-cancel" type="button">${label('client.accounts.cancel')}</button>
<button id="text-done" type="button" class="primary">${label('client.shared.done')}</button>
</div></div>`;
}
