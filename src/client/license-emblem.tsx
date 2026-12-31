import React from 'react';

function Shield() {
  return (
    <>
      <path strokeWidth="1.7" d="M50 5Q36 13 14 13V29Q14 62 50 83Q86 62 86 29V13Q64 13 50 5Z" />
      <path d="M50 9Q36 16 18 17V29Q18 60 50 78Q82 60 82 29V17Q64 16 50 9Z" />
      <path d="M27 23L40 21M60 21L73 23M45 64H55M48 67H52" />
      {[false, true].map((mirror) => (
        <g key={String(mirror)} transform={mirror ? 'translate(100 0) scale(-1 1)' : undefined}>
          <path d="M36 79Q15 68 10 48" />
          <path
            fill="currentColor"
            stroke="none"
            d="M11 52Q5 48 7 40Q12 43 11 52
               M15 60Q7 59 4 51Q12 53 15 60
               M16 62Q12 56 15 51Q19 57 16 62
               M22 69Q14 69 10 63Q18 63 22 69
               M23 70Q18 65 20 60Q25 64 23 70
               M31 76Q23 78 18 73Q25 71 31 76"
          />
        </g>
      ))}
    </>
  );
}

function Gallery() {
  return (
    <>
      <path strokeWidth="1.7" d="M7 24L50 5L93 24V28H7ZM10 71H90V76H10ZM6 76H94V81H6Z" />
      <path d="M8 24H92M23 21L50 9L77 21M15 31H85M31 67H69" />
      {[12, 74].map((x) => (
        <g key={x} transform={`translate(${x} 31)`}>
          <path strokeWidth="1.4" d="M0 0Q0 3 2 4V36H0V40H14V36H12V4Q14 3 14 0Z" />
          <path d="M2 4H12M2 36H12M5.3 7V33M8.7 7V33" />
        </g>
      ))}
      <path fill="currentColor" stroke="none" d="M50 73L54 76L50 79L46 76Z" />
    </>
  );
}

export function LicenseEmblem({
  tier,
  plural,
}: {
  tier: 'personal' | 'exhibition';
  plural: boolean;
}) {
  const personal = tier === 'personal';
  const name = personal ? 'Personal' : 'Exhibition';
  const kind = plural ? 'Display Licenses' : 'Display License';
  return (
    <svg
      role="img"
      aria-label={name + ' ' + kind}
      viewBox="0 0 160 160"
      width="100%"
      height="100%"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={personal ? 'M12 21H31M129 21H148' : 'M9 21H23M137 21H151'} strokeWidth=".8" />
      <g
        stroke="none"
        fill="currentColor"
        textAnchor="middle"
        fontFamily="Georgia, 'Times New Roman', serif"
      >
        <text x="80" y="27" fontSize="21" fontStyle="italic" fontWeight="normal">
          {name}
        </text>
        <text x="80" y="147" fontSize="17" fontWeight="normal" letterSpacing=".45">
          {kind}
        </text>
      </g>
      <g className="emblem-art" transform="translate(30 36)">
        {personal ? <Shield /> : <Gallery />}
        <path
          transform={personal ? 'translate(50 21)' : 'translate(50 17) scale(.75)'}
          strokeWidth="1.7"
          d="M-5 0H5M0-5V5M-3.5-3.5L3.5 3.5M-3.5 3.5L3.5-3.5"
        />
      </g>
    </svg>
  );
}
