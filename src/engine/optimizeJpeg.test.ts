import { describe, expect, it } from 'vitest';
import { jpegForDecode } from './optimizeJpeg';

// Marker-only samples exercise header screening without a native bitmap decoder.
const frame = [0xff, 0xc0, 0, 17, 8, 0, 100, 1, 44, 3, 1, 34, 0, 2, 17, 1, 3, 17, 1];
const scan = [0xff, 0xda, 0, 12, 3, 1, 0, 2, 17, 3, 17, 0, 63, 0];

describe('JPEG decode eligibility', () => {
  it('strips APP1 from the decode copy without rotating or modifying the source', async () => {
    const exif = [0xff, 0xe1, 0, 8, 69, 120, 105, 102, 0, 0];
    const input = [0xff, 0xd8, ...exif, ...frame, ...exif, ...scan];
    const bytes = Uint8Array.from([0, ...input]).subarray(1);
    const blob = jpegForDecode(bytes, 300, 100);
    expect(blob?.type).toBe('image/jpeg');
    expect(new Uint8Array(await blob!.arrayBuffer())).toEqual(Uint8Array.from([0xff, 0xd8, ...frame, ...scan]));
    expect([...bytes]).toEqual(input);
  });

  it('rejects invalid lengths, non-RGB frames, and dimensions inconsistent with the PDF', () => {
    const jpeg = (...parts: number[]) => Uint8Array.from([0xff, 0xd8, ...parts, ...scan]);
    expect(jpegForDecode(jpeg(...frame), 100, 300)).toBeUndefined();
    expect(jpegForDecode(jpeg(...frame, ...frame), 300, 100)).toBeUndefined();
    expect(jpegForDecode(jpeg(0xff, 0xe1, 0, 0, ...frame), 300, 100)).toBeUndefined();
    expect(jpegForDecode(jpeg(0xff, 0xe1, 0xff, 0xff, ...frame), 300, 100)).toBeUndefined();
    expect(jpegForDecode(jpeg(...frame.slice(0, 9), 4, ...frame.slice(10)), 300, 100)).toBeUndefined();
  });
});
