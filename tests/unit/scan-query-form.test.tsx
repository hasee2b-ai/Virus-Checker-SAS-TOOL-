import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ScanQueryForm } from '@/components/scan-query-form';

const INVALID =
  'Enter a URL starting with http:// or https://, or a file hash (MD5, SHA-1 or SHA-256).';

describe('ScanQueryForm', () => {
  it('has exactly one text input and one submit button', () => {
    const { container } = render(<ScanQueryForm onSubmit={vi.fn()} />);
    expect(container.querySelectorAll('input')).toHaveLength(1);
    expect(screen.getByRole('textbox', { name: 'URL or file hash' })).toHaveAttribute(
      'placeholder',
      'https://example.com or a file hash',
    );
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Check' })).toBeInTheDocument();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it('submits a URL on Enter', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<ScanQueryForm onSubmit={onSubmit} />);
    await user.type(
      screen.getByRole('textbox', { name: 'URL or file hash' }),
      '  HTTPS://EXAMPLE.COM/#x{Enter}',
    );
    expect(onSubmit).toHaveBeenCalledWith('https://example.com/');
  });

  it('submits a lowercase hash', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const hash = 'A'.repeat(64);
    render(<ScanQueryForm onSubmit={onSubmit} />);
    await user.type(screen.getByRole('textbox', { name: 'URL or file hash' }), `${hash}{Enter}`);
    expect(onSubmit).toHaveBeenCalledWith(hash.toLowerCase());
  });

  it('shows the inline error for invalid input and does not submit', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<ScanQueryForm onSubmit={onSubmit} />);
    const input = screen.getByRole('textbox', { name: 'URL or file hash' });

    await user.type(input, `example.com{Enter}`);

    expect(screen.getByRole('alert')).toHaveTextContent(INVALID);
    expect(document.getElementById('scan-query-error')).toHaveTextContent(INVALID);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'scan-query-sharing scan-query-error');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('supports disabled state and external errors', () => {
    render(<ScanQueryForm onSubmit={vi.fn()} disabled errorMessage="Server is busy." />);
    expect(screen.getByRole('textbox', { name: 'URL or file hash' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Check' })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: 'URL or file hash' })).toHaveAttribute(
      'aria-describedby',
      'scan-query-sharing scan-query-error',
    );
    expect(document.getElementById('scan-query-error')).toHaveTextContent('Server is busy.');
  });
});
