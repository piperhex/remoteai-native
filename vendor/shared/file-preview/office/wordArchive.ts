const MAX_PARTS = 4000;
const MAX_PART = 32 * 1024 * 1024;
const MAX_EXPANDED = 128 * 1024 * 1024;
const END_HEADER = 22;
const CENTRAL_HEADER = 46;

/** Bound the package directory before handing compressed document parts to the Word renderer. */
export function checkWordArchive(bytes: ArrayBuffer) {
  const view = new DataView(bytes);
  const short = (at: number) => view.getUint16(at, true);
  const long = (at: number) => view.getUint32(at, true);
  let end = bytes.byteLength - END_HEADER;
  const earliest = Math.max(0, end - 0xffff);
  while (end >= earliest && !(long(end) === 0x06054b50 && end + END_HEADER + short(end + 20) === bytes.byteLength)) {
    end--;
  }
  if (end < earliest || short(end + 4) || short(end + 6)) throw new Error('Invalid ZIP');
  const parts = short(end + 10);
  if (!parts || parts > MAX_PARTS || parts !== short(end + 8)) throw new Error('Invalid ZIP directory');
  let offset = long(end + 16);
  if (offset + long(end + 12) !== end) throw new Error('Invalid ZIP directory size');
  let total = 0;
  for (let index = 0; index < parts; index++) {
    if (offset + CENTRAL_HEADER > end || long(offset) !== 0x02014b50) throw new Error('Invalid ZIP entry');
    const size = long(offset + 24);
    total += size;
    if (size > MAX_PART || total > MAX_EXPANDED) throw new Error('Oversized ZIP');
    offset += CENTRAL_HEADER + short(offset + 28) + short(offset + 30) + short(offset + 32);
  }
  if (offset !== end) throw new Error('Invalid ZIP directory end');
}
