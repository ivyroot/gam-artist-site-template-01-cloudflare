import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { ArtistIdentity, ArtistWallet, GamCredit, nameChange } from '../src/client/artist-identity';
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

it('offers the full artist wallet address for copying behind a short label', () => {
  const html = render('Studio');
  expect(html).toContain('aria-label="Copy artist wallet address tz1ArtistAddress"');
  expect(html).toContain('>tz1Art…ress</button>');
});
it('shows the registered name as text until the artist edits it', () => {
  const html = render("fg&3😍'!");
  expect(html).toContain('fg&amp;3😍');
  expect(html).toContain('Artist Name set</span>');
  expect(html).not.toContain('<time');
  expect(html).toContain('>Artist Name</h2>');
  expect(html).toContain('Edit Artist Name');
  expect(html).not.toContain('<input');
});
it.each([0, 23])('shows the local calendar date at hour %i and preserves the timestamp', (hour) => {
  const timestamp = new Date(2026, 5, 11, hour, 30).toISOString();
  const html = render('Studio', false, timestamp);
  expect(html).toContain(`Artist Name set <time dateTime="${timestamp}">June 11, 2026</time>`);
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

it('shows the full selling address in the footer', () => {
  const address = 'tz1VSUr8wwNhLAzempoch5d6hLRiTh8Cjcjb';
  const html = renderToStaticMarkup(<ArtistWallet address={address} full />);
  expect(html).toContain('Artist Tezos Account: <button');
  expect(html).toContain(`>${address}</button>`);
  expect(html).toContain(`aria-label="Copy artist wallet address ${address}"`);
});

it('links only GAM when both an indexer and contract are configured', () => {
  const credit = (indexer: string, contract = 'KT1Example', explorer = '') =>
    renderToStaticMarkup(<GamCredit config={{ indexer, contract, explorer }} />);
  expect(credit('')).toBe('<div>Powered by GAM</div>');
  expect(credit('https://api.tzkt.io', '')).toBe('<div>Powered by GAM</div>');
  expect(credit('https://api.tzkt.io/')).toContain(
    'Powered by <a href="https://tzkt.io/KT1Example"',
  );
  expect(credit('https://api.tzkt.io', 'KT1Example', 'https://explorer.example/')).toContain(
    'href="https://explorer.example/KT1Example"',
  );
});
