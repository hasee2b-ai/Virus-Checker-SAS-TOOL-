import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FileDropZone } from '@/components/file-drop-zone';

const file = new File(['abc'], 'sample.txt', { type: 'text/plain' });

function dataTransfer(files: File[], entries?: ReadonlyArray<{ isDirectory: boolean }>) {
  return {
    files,
    items: files.map((_, index) => ({
      webkitGetAsEntry: () => entries?.[index] ?? { isDirectory: false },
    })),
  };
}

describe('FileDropZone', () => {
  it('associates the label with a real file input', () => {
    render(<FileDropZone onFile={vi.fn()} onReject={vi.fn()} />);
    const input = screen.getByLabelText('Choose a file');
    expect(input).toHaveAttribute('type', 'file');
    expect(screen.getByText('Check a file')).toBeInTheDocument();
  });

  it('calls onFile once and resets the input so the same file can be chosen again', async () => {
    const user = userEvent.setup();
    const onFile = vi.fn();
    render(<FileDropZone onFile={onFile} onReject={vi.fn()} />);
    const input = screen.getByLabelText<HTMLInputElement>('Choose a file');

    await user.upload(input, file);
    expect(onFile).toHaveBeenCalledTimes(1);
    expect(input.value).toBe('');

    await user.upload(input, file);
    expect(onFile).toHaveBeenCalledTimes(2);
  });

  it('changes the text and border style while dragging', () => {
    const { container } = render(<FileDropZone onFile={vi.fn()} onReject={vi.fn()} />);
    const zone = container.firstElementChild as HTMLElement;
    expect(zone.className).toContain('border-dashed');

    fireEvent.dragEnter(zone, { dataTransfer: dataTransfer([file]) });
    expect(screen.getByText('Drop to check')).toBeInTheDocument();
    expect(zone.className).toContain('border-solid');

    fireEvent.dragLeave(zone, { dataTransfer: dataTransfer([file]) });
    expect(screen.getByText('Choose a file')).toBeInTheDocument();
    expect(zone.className).toContain('border-dashed');
  });

  it('handles one dropped file and rejects several or a folder', () => {
    const onFile = vi.fn();
    const onReject = vi.fn();
    const { container } = render(<FileDropZone onFile={onFile} onReject={onReject} />);
    const zone = container.firstElementChild as HTMLElement;

    fireEvent.drop(zone, { dataTransfer: dataTransfer([file]) });
    expect(onFile).toHaveBeenCalledWith(file);

    fireEvent.drop(zone, { dataTransfer: dataTransfer([file, file]) });
    expect(onReject).toHaveBeenCalledWith('multiple');

    fireEvent.drop(zone, { dataTransfer: dataTransfer([file], [{ isDirectory: true }]) });
    expect(onReject).toHaveBeenCalledWith('folder');
  });

  it('prevents the browser from navigating on drop', () => {
    const { container } = render(<FileDropZone onFile={vi.fn()} onReject={vi.fn()} />);
    const zone = container.firstElementChild as HTMLElement;
    const event = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: dataTransfer([file]) });
    zone.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('blocks selection and drops while disabled', async () => {
    const user = userEvent.setup();
    const onFile = vi.fn();
    const onReject = vi.fn();
    const { container } = render(<FileDropZone onFile={onFile} onReject={onReject} disabled />);
    const input = screen.getByLabelText<HTMLInputElement>('Choose a file');
    expect(input).toBeDisabled();
    await user.upload(input, file);
    expect(onFile).not.toHaveBeenCalled();

    fireEvent.drop(container.firstElementChild as HTMLElement, {
      dataTransfer: dataTransfer([file]),
    });
    expect(onFile).not.toHaveBeenCalled();
    expect(onReject).not.toHaveBeenCalled();
  });
});
