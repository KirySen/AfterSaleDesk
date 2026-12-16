import { normalizeOriginalFilename } from './image-upload.options';

describe('normalizeOriginalFilename', () => {
  it('keeps ASCII and proper UTF-8 filenames unchanged', () => {
    expect(normalizeOriginalFilename('receipt-01.png')).toBe('receipt-01.png');
    expect(normalizeOriginalFilename('离职证明.PNG')).toBe('离职证明.PNG');
  });

  it('repairs UTF-8 filenames decoded as latin1 by multipart parsing', () => {
    const garbled = Buffer.from('离职证明.PNG', 'utf8').toString('latin1');
    expect(garbled).not.toBe('离职证明.PNG');
    expect(normalizeOriginalFilename(garbled)).toBe('离职证明.PNG');
  });

  it('removes path separators and control characters', () => {
    expect(normalizeOriginalFilename('../folder\\坏\u0000图.png')).toBe(
      '..folder坏图.png',
    );
  });

  it('truncates long filenames without dropping their extension', () => {
    const result = normalizeOriginalFilename(`${'a'.repeat(300)}.png`);
    expect(result.length).toBe(255);
    expect(result.endsWith('.png')).toBe(true);
  });
});
