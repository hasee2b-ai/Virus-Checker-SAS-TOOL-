// @vitest-environment node
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { HASH_MAX_BYTES } from '@/lib/constants';
import {
  EmptyFileError,
  FileTooBigToHashError,
  FileUnreadableError,
  hashFile,
} from '@/lib/file-hash';

const CHUNK = 4;

function bytes(size: number, seed = 7): Uint8Array {
  return Uint8Array.from({ length: size }, (_, index) => (index * seed + 11) % 256);
}

function fileOf(data: Uint8Array): File {
  const buffer = new ArrayBuffer(data.byteLength);
  new Uint8Array(buffer).set(data);
  return new File([buffer], 'blob');
}

describe('hashFile', () => {
  it.each([1, CHUNK - 1, CHUNK, CHUNK + 1, CHUNK * 3 + 1])(
    'matches node:crypto for %i bytes',
    async (size) => {
      const data = bytes(size);
      const expected = createHash('sha256').update(data).digest('hex');
      await expect(hashFile(fileOf(data), { chunkBytes: CHUNK })).resolves.toBe(expected);
    },
  );

  it('matches known vectors', async () => {
    await expect(
      hashFile(fileOf(new TextEncoder().encode('abc')), { chunkBytes: CHUNK }),
    ).resolves.toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    await expect(hashFile(fileOf(Uint8Array.from([0x61])), { chunkBytes: CHUNK })).resolves.toBe(
      'ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb',
    );
  });

  it('rejects an empty file before reading', async () => {
    const file = fileOf(new Uint8Array(0));
    const slice = vi.spyOn(file, 'slice');
    await expect(hashFile(file, { chunkBytes: CHUNK })).rejects.toBeInstanceOf(EmptyFileError);
    expect(slice).not.toHaveBeenCalled();
  });

  it('rejects a file over the hash cap before any slice', async () => {
    const file = fileOf(Uint8Array.from([1]));
    Object.defineProperty(file, 'size', { value: HASH_MAX_BYTES + 1 });
    const slice = vi.spyOn(file, 'slice');
    await expect(hashFile(file, { chunkBytes: CHUNK })).rejects.toBeInstanceOf(
      FileTooBigToHashError,
    );
    expect(slice).not.toHaveBeenCalled();
  });

  it('reports monotonic progress ending at exactly 1', async () => {
    const progress: number[] = [];
    await hashFile(fileOf(bytes(CHUNK * 3)), {
      chunkBytes: CHUNK,
      onProgress: (fraction) => progress.push(fraction),
    });
    expect(progress).toEqual([0.3333333333333333, 0.6666666666666666, 1]);
    expect(progress.at(-1)).toBe(1);
    expect([...progress].sort((a, b) => a - b)).toEqual(progress);
  });

  it('aborts mid-hash and stops reading further chunks', async () => {
    const controller = new AbortController();
    let reads = 0;
    const chunks = [Uint8Array.from([1]), Uint8Array.from([2]), Uint8Array.from([3])];
    const fake = {
      size: CHUNK * 3,
      slice: () => ({
        arrayBuffer: async () => {
          await Promise.resolve();
          reads += 1;
          const chunk = chunks[reads - 1] ?? chunks[0];
          if (!chunk) {
            throw new Error('missing chunk');
          }
          return chunk.buffer;
        },
      }),
    } as unknown as File;

    await expect(
      hashFile(fake, {
        chunkBytes: CHUNK,
        signal: controller.signal,
        onProgress: () => {
          controller.abort();
        },
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(reads).toBe(1);
  });

  it('maps read failures to FileUnreadableError without raw text', async () => {
    const fake = {
      size: CHUNK,
      slice: () => ({
        arrayBuffer: async () => {
          await Promise.resolve();
          throw new DOMException('secret path /home/user/private', 'NotReadableError');
        },
      }),
    } as unknown as File;

    await expect(hashFile(fake, { chunkBytes: CHUNK })).rejects.toBeInstanceOf(FileUnreadableError);
  });
});
