import { PrinterService } from './printer.service';

describe('PrinterService browser receipt printing', () => {
  let service: PrinterService;
  let area: HTMLDivElement;
  let layout: HTMLStyleElement;
  let print: jasmine.Spy;

  beforeEach(() => {
    service = new PrinterService();
    // Every test replaces native printing, so the test suite cannot print paper.
    print = spyOn(window, 'print').and.callFake(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
    area = document.createElement('div');
    area.id = 'printArea';
    area.className = 'print-receipt-wrap';
    document.body.appendChild(area);

    // Exercise actual browser layout, including the hidden-to-measuring transition.
    layout = document.createElement('style');
    layout.textContent = `
      #printArea { display: none; }
      #printArea.print-receipt-wrap--measuring {
        display: block !important;
        position: fixed;
        left: -10000px;
        top: 0;
        width: 58mm;
        visibility: hidden;
      }
      #printArea .test-line { height: 5mm; }
    `;
    document.head.appendChild(layout);
    setLines(2);
  });

  afterEach(async () => {
    window.dispatchEvent(new Event('afterprint'));
    await Promise.resolve();
    area.remove();
    layout.remove();
    document.getElementById('receipt-page')?.remove();
  });

  function setLines(count: number): void {
    area.replaceChildren();
    for (let index = 0; index < count; index++) {
      const line = document.createElement('div');
      line.className = 'test-line';
      line.textContent = `Receipt line ${index + 1}`;
      area.appendChild(line);
    }
  }

  function pageHeight(): number {
    const css = document.getElementById('receipt-page')?.textContent || '';
    const match = /size:\s*58mm\s+([\d.]+)mm/.exec(css);
    expect(match).withContext('print job must request a 58 mm custom paper size').not.toBeNull();
    return Number(match?.[1]);
  }

  async function waitForDialog(): Promise<void> {
    await document.fonts.ready;
    await Promise.resolve();
  }

  it('sizes short and long receipts from rendered content instead of a fixed sheet', async () => {
    const heights: number[] = [];
    const rectangles = spyOn(area, 'getBoundingClientRect').and.callThrough();
    print.and.callFake(() => {
      const measuredMm = rectangles.calls.mostRecent().returnValue.height * 25.4 / 96;
      const requestedMm = pageHeight();
      expect(requestedMm).toBeGreaterThan(measuredMm);
      expect(requestedMm).toBeLessThan(measuredMm + 1);
      heights.push(requestedMm);
      window.dispatchEvent(new Event('afterprint'));
    });

    expect(area.getBoundingClientRect().height).toBe(0);
    await service.printPage();
    setLines(22);
    await service.printPage();

    expect(print).toHaveBeenCalledTimes(2);
    expect(heights[1] - heights[0]).toBeCloseTo(100, 0);
    expect(area.classList.contains('print-receipt-wrap--measuring')).toBeFalse();
    expect(document.getElementById('receipt-page')).toBeNull();
  });

  it('uses the driver form without margins on a continuous roll and restores page settings', async () => {
    print.and.callFake(() => {
      const css = document.getElementById('receipt-page')?.textContent;
      expect(css).toContain('@page { size: auto; margin: 0; }');
      window.dispatchEvent(new Event('afterprint'));
    });
    await service.printPage(58, true);
    expect(print).toHaveBeenCalledTimes(1);
    expect(document.getElementById('receipt-page')).toBeNull();
  });

  it('keeps one print job active when print is requested again', async () => {
    print.and.stub();
    const pending = service.printPage();
    await waitForDialog();
    expect(print).toHaveBeenCalledTimes(1);
    const activeStyle = document.getElementById('receipt-page');

    await service.printPage();

    expect(print).toHaveBeenCalledTimes(1);
    expect(document.getElementById('receipt-page')).toBe(activeStyle);
    window.dispatchEvent(new Event('afterprint'));
    await pending;
  });

  it('removes receipt paper settings after cancelling and permits the next print', async () => {
    print.and.stub();
    const pending = service.printPage();
    await waitForDialog();
    expect(document.getElementById('receipt-page')).not.toBeNull();
    expect(area.classList.contains('print-receipt-wrap--measuring')).toBeFalse();

    // Browsers emit afterprint for both printing and closing the preview.
    window.dispatchEvent(new Event('afterprint'));
    await pending;
    expect(document.getElementById('receipt-page')).toBeNull();

    print.and.callFake(() => window.dispatchEvent(new Event('afterprint')));
    await service.printPage();
    expect(print).toHaveBeenCalledTimes(2);
    expect(document.getElementById('receipt-page')).toBeNull();
  });

  it('cleans up a failed print and allows a retry', async () => {
    print.and.throwError('Printer unavailable');

    await expectAsync(service.printPage()).toBeRejectedWithError('Printer unavailable');

    expect(document.getElementById('receipt-page')).toBeNull();
    expect(area.classList.contains('print-receipt-wrap--measuring')).toBeFalse();
    print.and.callFake(() => window.dispatchEvent(new Event('afterprint')));
    await service.printPage();
    expect(print).toHaveBeenCalledTimes(2);
  });

  it('rejects a missing receipt without opening the print dialog', async () => {
    area.remove();

    await expectAsync(service.printPage()).toBeRejectedWithError('Receipt is not ready to print.');

    expect(print).not.toHaveBeenCalled();
    expect(document.getElementById('receipt-page')).toBeNull();
  });

  it('rejects an empty receipt and releases the guard for a later receipt', async () => {
    area.replaceChildren();
    area.style.padding = '4mm';
    const rectangles = spyOn(area, 'getBoundingClientRect').and.callThrough();

    await expectAsync(service.printPage()).toBeRejectedWithError('Receipt has no printable content.');

    expect(rectangles.calls.mostRecent().returnValue.height).toBeGreaterThan(0);
    expect(print).not.toHaveBeenCalled();
    expect(area.classList.contains('print-receipt-wrap--measuring')).toBeFalse();
    setLines(2);
    await service.printPage();
    expect(print).toHaveBeenCalledTimes(1);
  });

  it('rejects a receipt that remains hidden when its measurement layout is unavailable', async () => {
    layout.remove();
    area.style.display = 'none';

    await expectAsync(service.printPage()).toBeRejectedWithError('Receipt has no printable content.');

    expect(print).not.toHaveBeenCalled();
    expect(document.getElementById('receipt-page')).toBeNull();
    expect(area.classList.contains('print-receipt-wrap--measuring')).toBeFalse();
  });
});
