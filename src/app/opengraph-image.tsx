import { ImageResponse } from 'next/og';
import { site } from '@/content/site';
import { OG_COLORS } from '@/lib/og-colors';

export const alt = `${site.name} — ${site.defaultTitle}`;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpenGraphImage(): ImageResponse {
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        padding: '96px',
        background: OG_COLORS.background,
        color: OG_COLORS.text,
        fontFamily: 'sans-serif',
      }}
    >
      <div style={{ fontSize: 104, fontWeight: 600, letterSpacing: '-0.03em' }}>{site.name}</div>
      <div style={{ width: 160, height: 1, marginTop: 40, background: OG_COLORS.accent }} />
      <div style={{ fontSize: 30, marginTop: 40, maxWidth: 900, lineHeight: 1.4 }}>
        {site.description}
      </div>
    </div>,
    size,
  );
}
