import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import terms from '../public/terms.md?raw';
import { LicenseText, SiteLicenseTerms } from '../src/client/license-terms';

it('renders shared terms, both tiers, and the screen limit with a plain-text download', () => {
  const html = renderToStaticMarkup(<SiteLicenseTerms terms={terms} />);
  expect(html).toContain('href="/terms.md"');
  expect(html).toContain('<h3>Shared License Terms</h3>');
  expect(html).toContain('<h3>Personal Use Tier</h3>');
  expect(html).toContain('<h3>Commercial Use Tier</h3>');
  expect(html).toContain(
    '<strong>One purchased license permits display on one screen at a time.</strong>',
  );
  expect(html).toContain('<ul><li>');
  expect(html).not.toContain('**');
});

it('treats HTML in edited terms as text', () => {
  const html = renderToStaticMarkup(<LicenseText terms={'<script>alert(1)</script>'} />);
  expect(html).toContain('&lt;script&gt;');
  expect(html).not.toContain('<script>');
});
