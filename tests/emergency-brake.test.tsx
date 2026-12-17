import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { canRetire, EmergencyBrake } from '../src/client/emergency-brake';
import { WebsiteRegistration } from '../src/client/website-registration';
import type { Catalog } from '../src/shared/model';

const render = (braked: boolean | null) =>
  renderToStaticMarkup(
    <EmergencyBrake
      data={
        {
          braked,
          config: { artist: 'tz1Artist', contract: 'KT1Gam', chainId: 'NetTest' },
        } as Catalog
      }
      busy={false}
      activate={vi.fn()}
    />,
  );
it('offers independent wallet retirement with a disabled confirmation button even before sync', () => {
  for (const status of [false, null]) {
    const html = render(status);
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('private key or seed phrase');
    expect(html.indexOf('For emergencies only')).toBeLessThan(html.indexOf('<button'));
    expect(html).toContain('<dialog');
    expect(html).toContain('confirm end account');
    expect(html).toContain('This is irreversible');
    expect(html).toContain('every website');
    expect(html).toContain('NetTest');
    expect(html).toContain('tz1Artist');
    expect(html).toContain('KT1Gam');
    expect(html).toContain('Nobody can reactivate');
    expect(html).toMatch(/<button[^>]*class="retire"[^>]*disabled/);
  }
});
it('shows confirmed retirement without another action or registration prompt', () => {
  const html = render(true);
  expect(html).toContain('Emergency Brake confirmed');
  expect(html).not.toContain('<button');
  expect(
    renderToStaticMarkup(
      <WebsiteRegistration
        origin="https://studio.example"
        websiteId="0"
        syncComplete
        busy={false}
        website={{ registered: false, url: null, registeredAt: null }}
        locked
        register={vi.fn()}
      />,
    ),
  ).not.toContain('<button');
});

it('requires the exact phrase and an idle wallet', () => {
  expect(canRetire('confirm end account', false)).toBe(true);
  expect(canRetire('confirm end account', true)).toBe(false);
  for (const value of [
    '',
    'RETIRE',
    'Confirm end account',
    'confirm end account ',
    ' confirm end account',
    'confirm  end account',
    'confirm end',
  ]) {
    expect(canRetire(value, false)).toBe(false);
  }
});
