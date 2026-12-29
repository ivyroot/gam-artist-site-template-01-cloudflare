import React from 'react';

// Render the small Markdown subset used by the license as escaped React text.
// Raw HTML and executable links are intentionally unsupported.
function inline(text: string, allowLinks: boolean) {
  if (allowLinks) {
    return text.split(/(\[[^\]]+\]\(https:\/\/[^\s)]+\))/g).map((part, i) => {
      const link = part.match(/^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/);
      return link ? (
        <a key={i} href={link[2]}>
          {link[1]}
        </a>
      ) : (
        <React.Fragment key={i}>{inline(part, false)}</React.Fragment>
      );
    });
  }
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, i) =>
      part.startsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : part,
    );
}

export function LicenseText({
  terms,
  allowLinks = false,
  contactEmail,
}: {
  terms: string;
  allowLinks?: boolean;
  contactEmail?: string;
}) {
  return (
    <div className="license-document">
      {terms
        .trim()
        .split(/\n\s*\n/)
        .map((block, i) => {
          const heading = block.match(/^(#{1,4}) (.+)$/);
          if (heading) {
            const Tag = `h${heading[1].length + 1}` as 'h2' | 'h3' | 'h4' | 'h5';
            return <Tag key={i}>{inline(heading[2], allowLinks)}</Tag>;
          }
          if (block.startsWith('- ')) {
            return (
              <ul key={i}>
                {block.split('\n').map((line, j) => (
                  <li key={j}>{inline(line.slice(2), allowLinks)}</li>
                ))}
              </ul>
            );
          }
          if (contactEmail && block.includes('[contact email]')) {
            return (
              <p key={i}>
                {block.split('[contact email]').map((part, j) => (
                  <React.Fragment key={j}>
                    {j > 0 && <a href={`mailto:${contactEmail}`}>{contactEmail}</a>}
                    {inline(part, allowLinks)}
                  </React.Fragment>
                ))}
              </p>
            );
          }
          return <p key={i}>{inline(block, allowLinks)}</p>;
        })}
    </div>
  );
}

export function SiteLicenseTerms({ terms }: { terms?: string }) {
  return (
    <section className="page">
      <p className="eyebrow">DISPLAY LICENSES</p>
      <h1>Display License Terms</h1>
      <p>
        <a href="/terms.md" download className="terms-download">
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
          </svg>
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
