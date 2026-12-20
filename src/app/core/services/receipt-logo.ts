/** Cup artwork shared by the browser receipt and the optional ESC/POS bitmap. */
export const CUP_PATHS = [
  { d: 'M16 10c-3-3 3-4.5 0-8M24 10c-3-3 3-4.5 0-8', stroke: 2.2 },
  { d: 'M7.5 13h25q2.5 0 2.5 2.5v1q0 2.5-2.5 2.5h-25Q5 19 5 16.5v-1Q5 13 7.5 13Z', stroke: 2.4 },
  { d: 'M8.6 19h22.8l-1.15 10H9.75z', stroke: 0 },
  { d: 'M7.5 19h25l-3 26q-.3 2.5-2.9 2.5H13.4q-2.6 0-2.9-2.5z', stroke: 2.4 },
  { d: 'M13.4 32.5l.6 11.5M17.8 32.5l.3 11.5M22.2 32.5l-.3 11.5M26.6 32.5l-.6 11.5', stroke: 1.8 },
];

/** GS v 0 uses one bit per dot, most significant bit first. No line feed needed. */
export function receiptLogoBytes(): Uint8Array {
  if (typeof document === 'undefined' || typeof Path2D === 'undefined') return new Uint8Array();
  const canvas = document.createElement('canvas');
  canvas.width = 48;
  canvas.height = 60;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new Uint8Array();
  ctx.scale(canvas.width / 40, canvas.height / 50);
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const { d, stroke } of CUP_PATHS) {
    const path = new Path2D(d);
    if (stroke) {
      ctx.lineWidth = stroke;
      ctx.stroke(path);
    } else ctx.fill(path);
  }
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const stride = canvas.width / 8;
  const bytes = new Uint8Array(8 + stride * canvas.height);
  bytes.set([0x1d, 0x76, 0x30, 0, stride, 0, canvas.height, 0]);
  for (let i = 0; i < data.length / 4; i++) {
    if (data[4 * i + 3] >= 128) bytes[8 + (i >> 3)] |= 0x80 >> (i % 8);
  }
  return bytes;
}
