import terms from '../../public/terms.md?raw';

// The same plain-text source is published as a downloadable static asset.
export function licenseTerms(): string {
  return terms;
}

export function termsDisposition(name: string): string {
  const date = terms.match(/^Last updated: (\d{4}-\d{2}-\d{2})$/m)?.[1];
  const site =
    Array.from(name.normalize().replace(/[^\p{L}\p{N}]+/gu, '-'))
      .slice(0, 48)
      .join('')
      .replace(/^-|-$/g, '') || 'site';
  const suffix = `-display-license-terms${date ? '-' + date : ''}.md`;
  const ascii = site.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '') || 'site';
  return `attachment; filename="${ascii}${suffix}"; filename*=UTF-8''${encodeURIComponent(site + suffix)}`;
}
