import sharp from 'sharp';

// The Pi has 4 cores and 4 GB shared with the browser: process one photo at a time on one thread,
// and don't keep libvips' operation cache around between photos.
sharp.concurrency(1);
sharp.cache(false);

export interface ProcessedPhoto {
  data: Buffer;
  /** Small, heavily blurred copy for backgrounds (the GPU never has to blur live). */
  blurred: Buffer;
  width: number;
  height: number;
  focusX: number;
  focusY: number;
}

/** Long edge of stored photos: enough for a full-screen 1080p layout, light to decode on a Pi. */
export const STORED_EDGE = 1920;
export const MAX_INPUT_PIXELS = 60_000_000;

/**
 * Normalises a downloaded photo for the Pi: applies EXIF rotation, fits it within 1920px,
 * strips metadata (including GPS), and finds its focus point with sharp's attention strategy
 * (which favours skin tones, saturation and contrast, so usually faces).
 */
export async function processPhoto(input: Buffer): Promise<ProcessedPhoto> {
  // 60 MP covers a 48 MP phone photo; anything bigger (or a decompression bomb) is refused rather than allowed to
  // take the server past its memory limit, which would restart it on every sync.
  const { data, info } = await sharp(input, { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS })
    .rotate()
    .resize({ width: STORED_EDGE, height: STORED_EDGE, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });

  // Run attention on a small square crop target; the reported point is in the uncropped image's coordinates.
  const small = await sharp(data).resize({ width: 512, height: 512, fit: 'inside' }).toBuffer({ resolveWithObject: true });
  const side = Math.min(small.info.width, small.info.height);
  const probe = await sharp(small.data)
    .resize(side, side, { fit: 'cover', position: sharp.strategy.attention })
    .toBuffer({ resolveWithObject: true });
  const ax = (probe.info as { attentionX?: number }).attentionX;
  const ay = (probe.info as { attentionY?: number }).attentionY;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));

  // 480px wide is plenty once blurred; the browser scales it up smoothly.
  const blurred = await sharp(data).resize({ width: 480, height: 480, fit: 'inside' }).blur(18).jpeg({ quality: 70 }).toBuffer();

  return {
    data,
    blurred,
    width: info.width,
    height: info.height,
    focusX: ax === undefined ? 0.5 : clamp(ax / small.info.width),
    focusY: ay === undefined ? 0.5 : clamp(ay / small.info.height),
  };
}
