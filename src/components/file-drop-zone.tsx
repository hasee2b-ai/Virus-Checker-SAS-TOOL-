'use client';

import { useRef, useState, type DragEvent } from 'react';
import { scanCopy } from '@/content/scan';

export interface FileDropZoneProps {
  readonly onFile: (file: File) => void;
  readonly onReject: (reason: 'multiple' | 'folder') => void;
  readonly disabled?: boolean;
  readonly describedBy?: string;
}

export function FileDropZone({
  onFile,
  onReject,
  disabled = false,
  describedBy,
}: FileDropZoneProps): React.JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null);
  const depth = useRef(0);
  const [dragging, setDragging] = useState(false);

  function handleChange(): void {
    const input = inputRef.current;
    const files = input?.files ?? null;
    const file = files?.[0];
    if (file) {
      onFile(file);
    }
    if (input) {
      input.value = '';
    }
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    if (disabled) {
      return;
    }
    depth.current += 1;
    setDragging(true);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    depth.current = Math.max(0, depth.current - 1);
    if (depth.current === 0) {
      setDragging(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    depth.current = 0;
    setDragging(false);
    if (disabled) {
      return;
    }

    const items = Array.from(event.dataTransfer.items);
    const entries = items
      .map((item) => {
        const getEntry = (item as { webkitGetAsEntry?: () => FileSystemEntry | null })
          .webkitGetAsEntry;
        return getEntry ? getEntry.call(item) : null;
      })
      .filter((entry): entry is FileSystemEntry => Boolean(entry));
    if (entries.some((entry) => entry.isDirectory)) {
      onReject('folder');
      return;
    }

    const files = Array.from(event.dataTransfer.files);
    if (files.length !== 1) {
      onReject('multiple');
      return;
    }
    onFile(files[0] ?? new File([], 'file'));
  }

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`mt-4 flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 border px-4 py-3 ${
        dragging ? 'border-solid border-accent' : 'border-dashed border-divider'
      } rounded-control`}
    >
      <span className="text-body font-semibold">{scanCopy.checkAFile}</span>
      <input
        ref={inputRef}
        id="scan-file"
        type="file"
        className="sr-only"
        disabled={disabled}
        aria-describedby={describedBy}
        onChange={handleChange}
      />
      <label
        htmlFor="scan-file"
        aria-disabled={disabled || undefined}
        className={`inline-flex min-h-11 cursor-pointer items-center text-body text-accent underline decoration-1 underline-offset-4 ${
          disabled ? 'pointer-events-none text-muted' : 'hover:text-text'
        }`}
      >
        {dragging ? scanCopy.dropToCheck : scanCopy.chooseFile}
      </label>
      <span className="fine-pointer-only text-small text-muted">{scanCopy.orDrop}</span>
    </div>
  );
}
