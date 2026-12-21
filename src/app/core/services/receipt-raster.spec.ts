import { rasterCommands, trimReceiptRows } from './receipt-raster';

describe('58 mm receipt dots', () => {
  function blank(rows: number): ImageData {
    const paper = new ImageData(384, rows);
    paper.data.fill(255);
    return paper;
  }

  it('trims both paper ends, keeps interior whitespace, and joins 24-row strips without feeding', () => {
    const image = blank(100);
    const dot = (x: number, y: number, grey = 0) => image.data.fill(grey, (y * 384 + x) * 4, (y * 384 + x) * 4 + 3);
    dot(0, 14, 245);
    dot(0, 20);
    dot(7, 20);
    dot(8, 20, 128);
    dot(383, 44);
    const trimmed = trimReceiptRows(image);
    expect(trimmed.height).toBe(25);
    const raw = rasterCommands(trimmed);
    expect(Array.from(raw.slice(0, 10))).toEqual([29, 118, 48, 0, 48, 0, 24, 0, 129, 128]);
    const next = 8 + 24 * 48;
    expect(raw.slice(10, next).some(Boolean)).toBeFalse();
    expect(Array.from(raw.slice(next, next + 8))).toEqual([29, 118, 48, 0, 48, 0, 1, 0]);
    expect(raw.length).toBe(next + 8 + 48);
    expect(raw[raw.length - 1]).toBe(1);
  });

  it('refuses empty content and unsupported widths', () => {
    expect(() => trimReceiptRows(blank(80))).toThrowError(/Empty/);
    expect(() => rasterCommands(new ImageData(576, 24))).toThrowError(/58 mm/);
  });
});
