import terms from '../../public/terms.md?raw';

// The same plain-text source is published as a downloadable static asset.
export function licenseTerms(): string {
  return terms;
}
