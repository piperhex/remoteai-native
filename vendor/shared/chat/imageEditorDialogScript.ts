// The same picker runs offline in the sandboxed editor and native WebView.
export const imageEditorDialogScript = String.raw`
(() => {
  const dialog = document.getElementById('color-dialog');
  const control = id => dialog.querySelector('#' + id);
  const plane = control('color-plane');
  const marker = plane.querySelector('.picker-marker');
  const hue = control('color-hue');
  const opacity = control('color-opacity');
  const saturation = control('color-saturation');
  const brightness = control('color-brightness');
  const hex = control('color-value');
  const channels = [...dialog.querySelectorAll('[data-channel]')];
  const apply = control('color-apply');
  const custom = document.getElementById('custom-color');
  let hsv = { h: 0, s: 0, v: 0 };
  let appliedHsv = hsv;
  let draft = color;
  let pointerId = null;

  function readHex(text) {
    const digits = text.trim().replace(/^#/, '');
    if (!/^(?:[\da-f]{3}|[\da-f]{6})$/i.test(digits)) return null;
    const full = digits.length === 3 ? [...digits].map(digit => digit + digit).join('') : digits;
    return full.match(/../g).map(pair => parseInt(pair, 16));
  }
  function rgbToHsv(rgb) {
    const [r, g, b] = rgb;
    const max = Math.max(...rgb), delta = max - Math.min(...rgb);
    // At black or gray an RGB value cannot determine the user's hue.
    let h = hsv.h;
    if (delta) {
      const sector = max === r ? (g - b) / delta : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
      h = (sector * 60 + 360) % 360;
    }
    return { h, s: max ? delta / max : hsv.s, v: max / 255 };
  }
  function rgbFromHsv() {
    const { h, s, v } = hsv;
    return [5, 3, 1].map(offset => {
      const k = (offset + h / 60) % 6;
      return Math.round(255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1))));
    });
  }
  function renderOpacity() {
    const alpha = Math.round(Number(opacity.value) * 255 / 100);
    const value = opacity.value + '%';
    control('opacity-value').textContent = value;
    opacity.setAttribute('aria-valuetext', value);
    const chosen = alpha === 255 ? draft : draft + alpha.toString(16).padStart(2, '0');
    control('color-preview').style.backgroundColor = chosen;
    return chosen;
  }
  opacity.addEventListener('input', renderOpacity);
  function renderColor(source) {
    const rgb = rgbFromHsv();
    draft = '#' + rgb.map(n => n.toString(16).padStart(2, '0')).join('');
    dialog.style.setProperty('--hue-color', 'hsl(' + hsv.h + ', 100%, 50%)');
    marker.style.left = hsv.s * 100 + '%';
    marker.style.top = (1 - hsv.v) * 100 + '%';
    dialog.style.setProperty('--solid', draft);
    renderOpacity();
    hue.value = Math.round(hsv.h);
    control('hue-value').textContent = hue.value + '°';
    hue.setAttribute('aria-valuetext', hue.value + '°');
    saturation.value = Math.round(hsv.s * 100);
    brightness.value = Math.round(hsv.v * 100);
    for (const axis of [saturation, brightness]) axis.setAttribute('aria-valuetext', axis.value + '%');
    if (source !== hex) hex.value = draft.toUpperCase();
    channels.forEach((field, index) => { if (source !== field) field.value = rgb[index]; });
    for (const field of [hex, ...channels]) field.removeAttribute('aria-invalid');
    apply.disabled = false;
  }
  function editValue(field) {
    let rgb;
    if (field === hex) rgb = readHex(hex.value);
    else if (channels.every(input => /^\d{1,3}$/.test(input.value) && Number(input.value) <= 255)) {
      rgb = channels.map(input => Number(input.value));
    }
    if (!rgb) {
      apply.disabled = true;
      field.setAttribute('aria-invalid', 'true');
      return;
    }
    hsv = rgbToHsv(rgb);
    renderColor(field);
  }
  for (const field of [hex, ...channels]) field.addEventListener('input', () => editValue(field));
  for (const slider of [hue, saturation, brightness]) slider.addEventListener('input', () => {
    if (slider === hue) hsv.h = Number(hue.value);
    if (slider === saturation) hsv.s = Number(saturation.value) / 100;
    if (slider === brightness) hsv.v = Number(brightness.value) / 100;
    renderColor();
  });
  plane.addEventListener('keydown', event => {
    const axes = { ArrowLeft: saturation, ArrowRight: saturation, ArrowDown: brightness, ArrowUp: brightness };
    const axis = axes[event.key];
    if (!axis) return;
    event.preventDefault();
    axis.focus({ preventScroll: true });
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') axis.stepDown();
    else axis.stepUp();
    axis.dispatchEvent(new Event('input'));
  });
  function pickPoint(event) {
    const box = plane.getBoundingClientRect();
    const unit = value => Math.max(0, Math.min(1, value));
    hsv.s = unit((event.clientX - box.left) / box.width);
    hsv.v = 1 - unit((event.clientY - box.top) / box.height);
    renderColor();
  }
  plane.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || pointerId !== null) return;
    event.preventDefault();
    saturation.focus({ preventScroll: true });
    pointerId = event.pointerId;
    plane.setPointerCapture(pointerId);
    pickPoint(event);
  });
  plane.addEventListener('pointermove', event => { if (event.pointerId === pointerId) pickPoint(event); });
  plane.addEventListener('pointerup', event => { if (event.pointerId === pointerId) pickPoint(event); });
  plane.addEventListener('lostpointercapture', () => { pointerId = null; });
  custom.addEventListener('click', () => {
    hsv = { ...appliedHsv };
    hsv = rgbToHsv(readHex(color.slice(0, 7)));
    opacity.value = color.length === 9 ? Math.round(parseInt(color.slice(7), 16) * 100 / 255) : 100;
    control('color-original').style.backgroundColor = color;
    renderColor();
    dialog.showModal();
  });
  control('color-cancel').addEventListener('click', () => dialog.close());
  apply.addEventListener('click', () => {
    color = renderOpacity();
    appliedHsv = { ...hsv };
    selectButton('#colors button', custom);
    const swatch = custom.querySelector('.swatch');
    swatch.setAttribute('data-custom', '');
    swatch.style.setProperty('--chosen', color);
    dialog.close();
  });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing && event.target.matches('.picker-fields input')) {
      event.preventDefault();
      apply.click();
    }
  });
})();
`;
