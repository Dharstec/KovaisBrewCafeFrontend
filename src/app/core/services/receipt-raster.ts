import { receiptHeightMm } from './printer.service';

/**
 * Render the same receipt as the print dialog, at the print head's resolution.
 * The H58 prints 384 dots across 48 mm. The paper edges aren't printable.
 */
export interface ReceiptRaster {
  dots: ImageData;
  pageMm: number;
}

export const DOTS_PER_MM = 8;
// Leave room for the GS v 0 headers and base64 in the bridge's 1 MiB request.
const MAX_PIXELS = 5_800_000;
const STYLE_KEYS = [
  'display', 'box-sizing', 'width', 'height', 'margin', 'padding',
  'border-top', 'border-right', 'border-bottom', 'border-left', 'border-radius',
  'border-collapse', 'border-spacing', 'grid-template-columns', 'grid-column',
  'column-gap', 'justify-content', 'align-items', 'vertical-align',
  'font-family', 'font-size', 'font-weight', 'font-variant-numeric', 'letter-spacing',
  'line-height', 'color', 'text-align', 'text-transform', 'white-space', 'overflow-wrap',
  'min-width', 'overflow', 'text-overflow',
];

/** Only the café template is copied. Its customer and product strings stay text nodes. */
function receiptSvg(receipt: HTMLElement, width: number, height: number, scale: number): string {
  const copy = receipt.cloneNode(true) as HTMLElement;
  const originals = [receipt, ...Array.from(receipt.querySelectorAll<HTMLElement>('*'))];
  const copies = [copy, ...Array.from(copy.querySelectorAll<HTMLElement>('*'))];
  originals.forEach((element, i) => {
    const css = getComputedStyle(element);
    for (const key of STYLE_KEYS) copies[i].style.setProperty(key, css.getPropertyValue(key));
  });
  copy.style.margin = '0';
  // Keep the CSS-pixel layout intact, then draw at 8 dots/mm, without upscaling a screenshot.
  const markup = new XMLSerializer().serializeToString(copy);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"
    viewBox="0 0 ${width / scale} ${height / scale}">
    <foreignObject width="100%" height="100%">${markup}</foreignObject></svg>`;
}

export async function renderReceiptRaster(): Promise<ReceiptRaster> {
  await document.fonts.ready;
  const area = document.getElementById('printArea');
  const receipt = area?.querySelector<HTMLElement>('.rc');
  if (!area || !receipt?.textContent?.trim()) throw new Error('Receipt is not ready to print.');
  const width = receipt.classList.contains('rc--80') ? 72 * DOTS_PER_MM : 48 * DOTS_PER_MM;
  let height: number, pageMm: number, svg: string;
  area.classList.add('print-receipt-wrap--measuring');
  try {
    const box = receipt.getBoundingClientRect();
    const scale = width / box.width;
    height = Math.ceil(box.height * scale);
    if (!Number.isFinite(height) || height <= 0 || width * height > MAX_PIXELS) {
      throw new Error('This receipt cannot fit in one image. Choose printer text or browser printing.');
    }
    pageMm = receiptHeightMm(box.height);
    svg = receiptSvg(receipt, width, height, scale);
  } finally {
    area.classList.remove('print-receipt-wrap--measuring');
  }

  const image = new Image();
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Cannot draw the receipt. Choose printer text.');
  try {
    await image.decode();
    context.fillStyle = 'white';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0);
    return { dots: trimReceiptRows(context.getImageData(0, 0, width, height)), pageMm };
  } catch {
    throw new Error('Could not draw the receipt. Choose printer text or browser printing.');
  }
}

/** Solid black dots keep thin strokes. Remove only leading and trailing white rows. */
export function trimReceiptRows(image: ImageData): ImageData {
  const { width, height, data } = image;
  let first = height, last = -1;
  for (let i = 0; i < data.length; i += 4) {
    const ink = data[i] < 160 && data[i + 3] >= 128;
    data[i] = data[i + 1] = data[i + 2] = ink ? 0 : 255;
    data[i + 3] = 255;
    if (!ink) continue;
    const row = Math.floor(i / (width * 4));
    if (row < first) first = row;
    last = row;
  }
  if (last < first) throw new Error('Empty receipt.');
  return new ImageData(data.slice(first * width * 4, (last + 1) * width * 4), width);
}

/** One job, short GS v 0 strips, no line feeds between strips or page advance. */
export function rasterCommands({ width, height, data }: ImageData): Uint8Array {
  if (width !== 48 * DOTS_PER_MM || height * width > MAX_PIXELS) {
    throw new Error('Use 58 mm paper for USB receipt graphics.');
  }
  const stride = width / 8;
  const rowsPerStrip = 24;
  const bytes = new Uint8Array(height * stride + Math.ceil(height / rowsPerStrip) * 8);
  let offset = 0;
  for (let y = 0; y < height; y += rowsPerStrip) {
    const rows = Math.min(rowsPerStrip, height - y);
    bytes.set([0x1d, 0x76, 0x30, 0, stride, 0, rows, 0], offset);
    offset += 8;
    for (let dot = 0; dot < rows * width; dot++) {
      if (data[(y * width + dot) * 4] === 0) bytes[offset + (dot >> 3)] |= 0x80 >> (dot % 8);
    }
    offset += rows * stride;
  }
  return bytes;
}
