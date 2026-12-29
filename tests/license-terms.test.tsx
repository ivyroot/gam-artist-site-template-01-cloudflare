import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import terms from '../public/terms.md?raw';
import { LicenseText, SiteLicenseTerms } from '../src/client/license-terms';

it('renders shared terms, both tiers, and the screen limit with a plain-text download', () => {
  const html = renderToStaticMarkup(<SiteLicenseTerms terms={terms} />);
  expect(html).toContain('href="/terms.md"');
  expect(html).toContain('<h3>Shared License Terms</h3>');
  expect(html).toContain('<h4>7. Sales, returns and refunds</h4>');
  expect(html).toContain('<strong>All sales are final, subject to applicable law.</strong>');
  expect(html).toContain('You keep all rights and remedies provided by applicable law.');
  expect(html).toContain('<h4>9. Severability</h4>');
  expect(html).toContain('the remaining provisions will continue in full force and effect');
  expect(html).toContain('<h4>10. License Tiers</h4>');
  expect(html).toContain('<h5>A. Personal Display Tier</h5>');
  expect(html).toContain('<h5>B. Exhibition Display Tier</h5>');
  expect(html).toContain(
    '<strong>One purchased license permits display on one screen at a time.</strong>',
  );
  expect(html).toContain('Both licenses are for in-person viewing.');
  expect(html).toContain('Both free and ticketed exhibitions are covered.');
  expect(html).toContain('Publish the artwork itself online');
  expect(html).toContain('virtual gallery');
  expect(html).toContain('Broadcast or stream the artwork to remote viewers');
  expect(html).toContain('Incorporate the artwork into another creative work');
  expect(html).toContain('<ul><li>');
  expect(html).not.toContain('**');
});

it('treats HTML in edited terms as text', () => {
  const html = renderToStaticMarkup(<LicenseText terms={'<script>alert(1)</script>'} />);
  expect(html).toContain('&lt;script&gt;');
  expect(html).not.toContain('<script>');
});

it('renders HTTPS provider links only when enabled and leaves unsafe links as text', () => {
  const terms = '- [Provider](https://example.org/) and [unsafe](javascript:alert)';
  const html = renderToStaticMarkup(<LicenseText terms={terms} allowLinks />);
  expect(html).toContain('<li><a href="https://example.org/">Provider</a>');
  expect(html).not.toContain('href="javascript:');
  expect(renderToStaticMarkup(<LicenseText terms={terms} />)).not.toContain('<a ');
});

it('links the website manager in the privacy contact paragraph', () => {
  const html = renderToStaticMarkup(
    <LicenseText
      terms="Contact the website manager at [contact email]."
      contactEmail="support@example.org"
      allowLinks
    />,
  );
  expect(html).toContain(
    'website manager at <a href="mailto:support@example.org">support@example.org</a>.',
  );
});
