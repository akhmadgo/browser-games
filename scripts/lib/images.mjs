// Image checks. The byte checks need no packages; sharp is loaded only when pixels are read.
import { LIMITS } from './rules.mjs';

const MAX_PIXELS = 40_000_000;

/** { format: 'jpg' | 'png' | 'webp', animated } from the file's own bytes, or null for anything else. */
export function inspectImage(bytes) {
  const ascii = (from, to) => bytes.toString('latin1', from, to);
  if (bytes.length < 32) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { format: 'jpg', animated: false };
  if (ascii(0, 8) === '\x89PNG\r\n\x1a\n') {
    for (let at = 8; at + 8 <= bytes.length; at += 12 + bytes.readUInt32BE(at)) {
      const type = ascii(at + 4, at + 8);
      if (type === 'acTL') return { format: 'png', animated: true };
      if (type === 'IDAT') break;
    }
    return { format: 'png', animated: false };
  }
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') {
    return { format: 'webp', animated: ascii(12, 16) === 'VP8X' && (bytes[20] & 0x02) !== 0 };
  }
  return null;
}

/**
 * Whether these bytes have the exact shape that makeCover writes: one lossy 1280x720 frame and nothing else.
 * Reads the header only, so a job that can write to the repository never decodes the image.
 */
export function isStoredCover(bytes) {
  const ascii = (from, to) => bytes.toString('latin1', from, to);
  if (bytes.length < 64 || bytes.length > LIMITS.cover.maxBytes) return false;
  if (ascii(0, 4) !== 'RIFF' || ascii(8, 16) !== 'WEBPVP8 ' || ascii(23, 26) !== '\x9d\x01\x2a') return false;
  const data = bytes.readUInt32LE(16);
  return bytes.readUInt32LE(4) === bytes.length - 8 && 20 + data + (data % 2) === bytes.length
    && (bytes[20] & 1) === 0 && bytes.readUInt16LE(26) === 1280 && bytes.readUInt16LE(28) === 720;
}

async function open(bytes) {
  const { default: sharp } = await import('sharp');
  return sharp(bytes, { limitInputPixels: MAX_PIXELS, failOn: 'error' });
}

/** Everything wrong with a cover's pixels, as plain sentences. */
export async function coverProblems(bytes) {
  if (!inspectImage(bytes)) return ['The cover is not a JPEG, PNG or WebP image.'];
  const { minWidth, minHeight, ratio, ratioTolerance } = LIMITS.cover;
  try {
    const image = await open(bytes);
    const { width, height, pages = 1 } = await image.metadata();
    const problems = [];
    if (pages > 1) problems.push('The cover is animated. Use a still image.');
    if (width < minWidth || height < minHeight) problems.push(`The cover is ${width}x${height}. Use at least ${minWidth}x${minHeight}. 1280x720 works well.`);
    if (Math.abs(width / height / ratio - 1) > ratioTolerance) problems.push(`The cover is ${width}x${height}. Crop it to 16:9, for example 1280x720.`);
    if (!problems.length) await image.stats(); // decodes every pixel, so a cut-off file fails here
    return problems;
  } catch {
    return ['The cover cannot be read. It may be damaged or far too large. Save it again as a JPEG, PNG or WebP.'];
  }
}

/** Re-encodes a submitted image to a 1280x720 WebP. No original bytes or metadata survive. Throws a plain message. */
export async function makeCover(bytes) {
  const { minWidth, minHeight } = LIMITS.cover;
  const kind = inspectImage(bytes);
  if (!kind) throw new Error('The cover is not a JPEG, PNG or WebP image.');
  if (kind.animated) throw new Error('The cover is animated. Use a still image.');
  let size;
  let output;
  try {
    const image = await open(bytes);
    size = (await image.metadata()).autoOrient;
    if (size.width >= minWidth && size.height >= minHeight) {
      output = await image.autoOrient().resize(1280, 720, { fit: 'cover' }).flatten({ background: '#000' }).webp({ quality: 84 }).toBuffer();
    }
  } catch {
    throw new Error('The cover cannot be read. Save it again as a JPEG, PNG or WebP.');
  }
  if (!output) throw new Error(`The cover is ${size.width}x${size.height}. Use at least ${minWidth}x${minHeight}.`);
  return output;
}
