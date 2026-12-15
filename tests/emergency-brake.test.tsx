import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { EmergencyBrake } from '../src/client/emergency-brake';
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
    expect(html).toContain('Type RETIRE');
    expect(html).toContain('tz1Artist');
    expect(html).toContain('KT1Gam');
    expect(html).toContain('Nobody can undo');
    expect(html).toMatch(/<button[^>]*disabled/);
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
