import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { Inventory } from '../src/client/inventory';
import type { Catalog, Work } from '../src/shared/model';

vi.mock('../src/client/wallet', () => ({ send: vi.fn() }));

const work: Work = {
  id: '7',
  kind: 'listing',
  title: 'Snow',
  active: true,
  description: '',
  personal_price: '1000000',
  exhibition_price: '0',
  website_id: '0',
};
const works: Work[] = [
  work,
  { ...work, kind: 'collection', title: 'Winter', active: false, members: ['7'] },
];
function render(
  path = '',
  items = works,
  user: React.ComponentProps<typeof Inventory>['user'] = { role: 'admin', address: 'tz1artist' },
) {
  const data = {
    works: items,
    config: { ready: true, artist: 'tz1artist', origin: 'https://example.org', websiteId: '0' },
    braked: false,
    sync: { complete: true, level: 10 },
  } as Catalog;
  return renderToStaticMarkup(
    <Inventory
      path={'/stockroom' + path}
      data={data}
      user={user}
      busy={false}
      act={vi.fn()}
      reload={vi.fn()}
      signIn={vi.fn()}
      setNotice={vi.fn()}
    />,
  );
}
it('lists active and inactive inventory with distinct edit links and no forms', () => {
  const html = render();
  for (const item of works) {
    expect(html).toContain(item.title);
    expect(html).toContain('href="/stockroom/edit/' + item.kind + '/7"');
  }
  expect(html).toContain('Inactive');
  expect(html).not.toMatch(/<form|Website registration|Promotional image library/);
  expect(render('', [])).toContain('No listings or collections');
});
it('opens the matching editor even when IDs overlap', () => {
  for (const item of works) {
    const html = render('/edit/' + item.kind + '/7');
    expect(html).toContain('value="' + item.title + '"');
    expect(html).toContain('Promotional images for this ' + item.kind);
  }
  expect(render('/edit/listing/8')).not.toContain('<form');
});
it('keeps new art, photo management and registration separate', () => {
  expect(render('/new-art')).toContain('<h2>Create a Listing</h2>');
  expect(render('/new-art/collection')).toContain('<h2>New collection</h2>');
  const photos = render('/promo-photos');
  expect(photos).toContain('Promotional image library');
  expect(photos).not.toMatch(/<form|Website registration|Sync chain/);
  const website = render('/website');
  expect(website).toContain('Website registration');
  expect(website).toContain('Website data export');
  expect(website).toContain('/api/export');
  expect(website).not.toMatch(/<form|Promotional image library/);
});

it.each(['listing', 'collection'])('requires registration before starting a %s', (kind) => {
  const html = render(kind === 'listing' ? '/new-art' : '/new-art/collection');
  expect(html).toContain('class="button registration-required" href="/stockroom/website"');
  expect(html).toContain(
    `Before creating ${kind}s you need to register this web storefront onchain.`,
  );
  expect(html).toContain('LOCKED');
  expect(html).toContain('Title (required)');
  expect(html).toContain(kind === 'listing' ? '>Type<' : 'Short description');
  expect(html).not.toMatch(/<form|<input|<textarea|Extended description|Promotional images/);
  const edit = render('/edit/' + kind + '/7');
  expect(edit).not.toContain('registration-required');
  expect(edit).toContain('Promotional images for this ' + kind);
});

it('uses listing terminology in the listing forms and keeps collection controls distinct', () => {
  for (const path of ['/new-art', '/edit/listing/7']) {
    const html = render(path);
    expect(html.replace(/<[^>]+>/g, ' ')).not.toMatch(/\b(?:art)?works?\b/i);
  }
  expect(render('/edit/listing/7')).toContain('Listing gallery');
  expect(render('/edit/collection/7')).toContain('Collection gallery');
});

it.each([
  { role: null, address: null },
  { role: 'buyer', address: 'tz1collector' },
  { role: 'buyer', address: 'tz1artist' },
  { role: 'admin', address: 'tz1previous' },
])('shows only artist sign-in on every private route for %o', (user) => {
  const prompt = render('', works, user);
  expect(prompt).toContain('Sign in as artist');
  expect(prompt).not.toMatch(/<nav|Inventory|New Art|Promo Photos|Website|Account|Snow|<form/);
  for (const path of [
    '/new-art',
    '/new-art/collection',
    '/promo-photos',
    '/website',
    '/account',
    '/edit/listing/7',
    '/edit/collection/7',
  ]) {
    expect(render(path, works, user)).toBe(prompt);
  }
});
