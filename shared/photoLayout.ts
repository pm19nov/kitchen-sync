/**
 * Where to anchor a photo when it is cropped to fill a box (CSS object-fit: cover),
 * so its focus point stays as close to the centre of the box as the crop allows.
 * Returns CSS object-position percentages.
 */
export function objectPosition(
  imageW: number,
  imageH: number,
  boxW: number,
  boxH: number,
  focusX: number,
  focusY: number,
): { x: number; y: number } {
  const scale = Math.max(boxW / imageW, boxH / imageH);
  const axis = (imageLen: number, boxLen: number, focus: number): number => {
    const overflow = imageLen * scale - boxLen;
    if (overflow <= 0.5) return 50;
    const start = focus * imageLen * scale - boxLen / 2;
    return Math.round(Math.min(1, Math.max(0, start / overflow)) * 1000) / 10;
  };
  return { x: axis(imageW, boxW, focusX), y: axis(imageH, boxH, focusY) };
}
