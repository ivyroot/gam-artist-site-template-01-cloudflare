import React from 'react';

// Render the small Markdown subset used by the license as escaped React text.
// Raw HTML and executable links are intentionally unsupported.
function inline(text: string) {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, i) =>
      part.startsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : part,
    );
}

export function LicenseText({ terms }: { terms: string }) {
  return (
    <div className="license-document">
      {terms
        .trim()
        .split(/\n\s*\n/)
        .map((block, i) => {
          const heading = block.match(/^(#{1,3}) (.+)$/);
          if (heading) {
            const Tag = `h${heading[1].length + 1}` as 'h2' | 'h3' | 'h4';
            return <Tag key={i}>{inline(heading[2])}</Tag>;
          }
          if (block.startsWith('- ')) {
            return (
              <ul key={i}>
                {block.split('\n').map((line, j) => (
                  <li key={j}>{inline(line.replace(/^- /, ''))}</li>
                ))}
              </ul>
            );
          }
          return <p key={i}>{inline(block)}</p>;
        })}
    </div>
  );
}

export function SiteLicenseTerms({ terms }: { terms?: string }) {
  return (
    <section className="page">
      <p className="eyebrow">DISPLAY LICENSES</p>
      <h1>Artwork Display License Terms</h1>
      <p>
        <a href="/terms.md" download>
          Download the plain-text license (Markdown)
        </a>
      </p>
      {terms ? (
        <LicenseText terms={terms} />
      ) : (
        <p>The license could not be loaded. Please reload this page.</p>
      )}
    </section>
  );
}
