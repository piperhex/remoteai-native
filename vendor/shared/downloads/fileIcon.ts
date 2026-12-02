// Download hosts render 32px PNGs. Keep peer metadata self-contained and bounded, including restored records.
const MAX_ICON_URL_LENGTH = 16 * 1024;
export function downloadIconUrl(value: unknown): string | undefined {
  return typeof value === 'string' && value.length <= MAX_ICON_URL_LENGTH
    && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(value) ? value : undefined;
}
