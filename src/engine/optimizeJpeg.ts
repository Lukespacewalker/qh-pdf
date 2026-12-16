import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib';
import type { CompressionLevel } from './PdfCompression';

type ImageLevel = Exclude<CompressionLevel, 'lossless'>;
const name = PDFName.of;

function number(dict: PDFDict, key: string) {
  const value = dict.lookup(name(key));
  return value instanceof PDFNumber ? value.asNumber() : NaN;
}

function isRgb(dict: PDFDict) {
  const space = dict.lookup(name('ColorSpace'));
  if (space === name('DeviceRGB')) return true;
  if (!(space instanceof PDFArray) || space.lookup(0) !== name('ICCBased')) return false;
  const profile = space.lookup(1);
  return profile instanceof PDFRawStream && number(profile.dict, 'N') === 3;
}

// Check the actual frame before allocating a bitmap. PDF image placement ignores
// EXIF orientation, whereas createImageBitmap may apply it, even for a 180° turn.
export function jpegForDecode(bytes: Uint8Array, width: number, height: number): Blob | undefined {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 4 || data.getUint16(0) !== 0xffd8) return;
  const parts: BlobPart[] = [];
  let start = 0;
  let frame = false;
  for (let offset = 2; offset + 4 <= bytes.length;) {
    const marker = data.getUint16(offset);
    if (marker === 0xffda) {
      if (!frame) return;
      parts.push(Uint8Array.from(bytes.subarray(start)));
      return new Blob(parts, { type: 'image/jpeg' });
    }
    const length = data.getUint16(offset + 2);
    const next = offset + 2 + length;
    if (marker < 0xff00 || length < 2 || next > bytes.length) return;
    if (marker === 0xffc0 || marker === 0xffc1 || marker === 0xffc2) {
      if (frame || length !== 17 || bytes[offset + 4] !== 8 || bytes[offset + 9] !== 3 ||
          data.getUint16(offset + 5) !== height || data.getUint16(offset + 7) !== width) return;
      frame = true;
    }
    if (marker === 0xffe1) {
      parts.push(Uint8Array.from(bytes.subarray(start, offset)));
      start = next;
    }
    offset = next;
  }
}

async function reencode(stream: PDFRawStream, level: ImageLevel) {
  const dict = stream.dict;
  const filter = dict.lookup(name('Filter'));
  const codec = filter instanceof PDFArray && filter.size() === 1 ? filter.lookup(0) : filter;
  if (codec !== name('DCTDecode') || dict.lookup(name('Subtype')) !== name('Image') ||
      number(dict, 'BitsPerComponent') !== 8 || !isRgb(dict) || stream.getContentsSize() < 16_384 ||
      ['Mask', 'SMask', 'ImageMask', 'Decode', 'DecodeParms', 'F'].some(key => dict.has(name(key)))) return;

  const width = number(dict, 'Width');
  const height = number(dict, 'Height');
  if (![width, height].every(n => Number.isInteger(n) && n > 0 && n <= 8192) || width * height > 24_000_000) return;
  const jpeg = jpegForDecode(stream.getContents(), width, height);
  if (!jpeg) return;
  // Preserve the PDF color space and its ICC profile, without applying a
  // second color transform from the JPEG's own metadata.
  const bitmap = await createImageBitmap(jpeg, { colorSpaceConversion: 'none' });
  const scale = level === 'small' ? Math.min(1, 2400 / Math.max(width, height)) : 1;
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  try {
    if (bitmap.width !== width || bitmap.height !== height) return;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('Canvas unavailable');
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const encoded = await canvas.convertToBlob({ type: 'image/jpeg', quality: level === 'small' ? 0.55 : 0.75 });
    if (encoded.type !== 'image/jpeg' || encoded.size >= stream.getContentsSize()) return;
    const next = dict.clone();
    next.set(name('Width'), PDFNumber.of(canvas.width));
    next.set(name('Height'), PDFNumber.of(canvas.height));
    return PDFRawStream.of(next, new Uint8Array(await encoded.arrayBuffer()));
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}

export async function optimizeJpegs(source: Uint8Array<ArrayBuffer>, level: ImageLevel) {
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return source;
  const pdf = await PDFDocument.load(source, { updateMetadata: false });
  let changed = false;
  // One shared image can appear on many pages and inside nested forms. Keep
  // its reference and all drawing commands intact. Decode only one at a time.
  for (const [ref, stream] of pdf.context.enumerateIndirectObjects()) {
    if (!(stream instanceof PDFRawStream)) continue;
    const replacement = await reencode(stream, level);
    if (!replacement) continue;
    pdf.context.assign(ref, replacement);
    changed = true;
  }
  if (!changed) return source;
  const result = await pdf.save();
  return result.length < source.length ? Uint8Array.from(result) : source;
}
