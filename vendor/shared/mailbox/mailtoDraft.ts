/** Mailto fields are URI components. A literal plus sign is part of the address or text. */
export function mailtoDraft(href: string) {
  const url = new URL(href);
  const fields = new URLSearchParams(url.search.slice(1).replaceAll('+', '%2B'));
  let recipient = url.pathname;
  try { recipient = decodeURIComponent(recipient); } catch { /* Keep malformed escapes editable. */ }
  return { to: [recipient, ...fields.getAll('to')].filter(Boolean).join(', '),
    subject: fields.get('subject') ?? '', body: fields.get('body') ?? '' };
}
