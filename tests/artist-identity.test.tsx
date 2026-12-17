import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { ArtistIdentity, nameChange } from '../src/client/artist-identity';
import type { Catalog } from '../src/shared/model';

const render = (
  artistName: string | null,
  artistNameUnavailable = false,
  artistNameUpdatedAt?: string,
) =>
  renderToStaticMarkup(
    <ArtistIdentity
      data={
        {
          artistName,
          artistNameUpdatedAt,
          artistNameUnavailable,
          braked: false,
          config: { artist: 'tz1ArtistAddress' },
        } as Catalog
      }
      busy={false}
      retry={vi.fn()}
      save={vi.fn()}
      verified={vi.fn()}
    />,
  );

it('shows the registered name as text until the artist edits it', () => {
  const html = render("fg&3😍'!");
  expect(html).toContain('fg&amp;3😍');
  expect(html).toContain('✓ Artist Name set on-chain</span>');
  expect(html).not.toContain('<time');
  expect(html).toContain('>Artist Name</h2>');
  expect(html).toContain('Edit Artist Name');
  expect(html).not.toContain('<input');
});
it('shows the last name change in UTC', () => {
  const html = render('Studio', false, '2026-06-12T00:05:00.000Z');
  expect(html).toContain(
    '✓ Artist Name set on-chain · <time dateTime="2026-06-12T00:05:00.000Z">June 12, 2026</time>',
  );
});
it('distinguishes a missing registration from a failed lookup', () => {
  expect(render(null)).toContain('Set Artist Name');
  expect(render(null, true)).toContain('Check again');
  expect(render(null, true)).not.toContain('Set Artist Name');
});
it('checks trimmed UTF-8 bytes and prevents empty or redundant submissions', () => {
  expect(nameChange("fg&3😍'!", '')).toMatchObject({ bytes: 10, valid: true });
  expect(nameChange(' A ', 'A').valid).toBe(false);
  expect(nameChange(' ', 'A').valid).toBe(false);
  expect(nameChange('😍'.repeat(50), '').valid).toBe(true);
  expect(nameChange('😍'.repeat(51), '').valid).toBe(false);
});
