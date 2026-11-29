import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { HASH_CHUNK_BYTES, HASH_MAX_BYTES } from './constants';

export class EmptyFileError extends Error {
  constructor() {
    super('The file is empty.');
    this.name = 'EmptyFileError';
  }
}

export class FileTooBigToHashError extends Error {
  constructor() {
    super('The file is too large to check here.');
    this.name = 'FileTooBigToHashError';
  }
}

export class FileUnreadableError extends Error {
  constructor() {
    super('The file could not be read.');
    this.name = 'FileUnreadableError';
  }
}

export interface HashFileOptions {
  readonly signal?: AbortSignal;
  readonly onProgress?: (fraction: number) => void;
  readonly chunkBytes?: number;
}

function aborted(): DOMException {
  return new DOMException('Hashing aborted.', 'AbortError');
}

/** Incremental SHA-256 over file slices; at most one chunk is held in memory. */
export async function hashFile(
  file: File,
  { signal, onProgress, chunkBytes = HASH_CHUNK_BYTES }: HashFileOptions = {},
): Promise<string> {
  if (file.size === 0) {
    throw new EmptyFileError();
  }
  if (file.size > HASH_MAX_BYTES) {
    throw new FileTooBigToHashError();
  }

  const size = Math.max(1, Math.floor(chunkBytes));
  const hasher = sha256.create();
  let processed = 0;
  let lastReported = 0;

  while (processed < file.size) {
    if (signal?.aborted) {
      throw aborted();
    }
    const end = Math.min(processed + size, file.size);
    let buffer: ArrayBuffer;
    try {
      buffer = await file.slice(processed, end).arrayBuffer();
    } catch {
      throw new FileUnreadableError();
    }
    if (signal?.aborted) {
      throw aborted();
    }

    hasher.update(new Uint8Array(buffer));
    processed = end;

    const fraction = Math.min(1, processed / file.size);
    if (onProgress && fraction > lastReported) {
      lastReported = fraction;
      onProgress(fraction);
    }

    if (processed < file.size) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
    }
  }

  if (onProgress && lastReported < 1) {
    onProgress(1);
  }
  return bytesToHex(hasher.digest());
}
