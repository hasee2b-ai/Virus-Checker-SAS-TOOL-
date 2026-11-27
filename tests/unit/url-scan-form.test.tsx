import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { UrlScanForm } from '@/components/url-scan-form';

describe('UrlScanForm', () => {
  it('associates the visible label with the input', () => {
    render(<UrlScanForm onSubmit={vi.fn()} />);
    expect(screen.getByRole('textbox', { name: 'URL to scan' })).toHaveAttribute('type', 'url');
  });

  it('submits the trimmed, normalized URL on Enter', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<UrlScanForm onSubmit={onSubmit} />);

    await user.type(
      screen.getByRole('textbox', { name: 'URL to scan' }),
      '  HTTPS://Example.COM/#x{Enter}',
    );

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith('https://example.com/');
  });

  it('shows an inline error and does not submit an invalid URL', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<UrlScanForm onSubmit={onSubmit} />);
    const input = screen.getByRole('textbox', { name: 'URL to scan' });

    await user.type(input, 'ftp://example.com{Enter}');

    expect(screen.getByRole('alert')).toHaveTextContent('Enter a public http or https URL.');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'scan-url-error');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('disables both controls when disabled', () => {
    render(<UrlScanForm onSubmit={vi.fn()} disabled />);
    expect(screen.getByRole('textbox', { name: 'URL to scan' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Scan URL' })).toBeDisabled();
  });

  it('links an externally supplied error via aria-describedby', () => {
    render(<UrlScanForm onSubmit={vi.fn()} errorMessage="Server is busy." />);
    const input = screen.getByRole('textbox', { name: 'URL to scan' });
    expect(input).toHaveAttribute('aria-describedby', 'scan-url-error');
    expect(document.getElementById('scan-url-error')).toHaveTextContent('Server is busy.');
  });
});
