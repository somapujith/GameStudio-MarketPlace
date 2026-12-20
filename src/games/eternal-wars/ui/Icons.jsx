// SVG icons for the Eternal Wars UI (UI agent): abilities, elements, currencies, weapons and small controls.
// Painted-flat: a fill in currentColor (or fixed paint) with a dark indigo ink outline, no glow. viewBox 0 0 48 48.
import { memo } from 'react';

const INK = '#1a1030';
const ink = { stroke: INK, strokeWidth: 2.2, strokeLinejoin: 'round', strokeLinecap: 'round' };

const PATHS = {
  // ---- abilities
  sword: (
    <>
      <path d="M12.5 31.5 33.5 10.5 40.5 7.5 37.5 14.5 16.5 35.5Z" fill="#f3ead2" {...ink} />
      <path d="M33.5 10.5 37.5 14.5" stroke="#b9ab8f" strokeWidth="1.4" />
      <path d="M9 27.5 20.5 39" stroke={INK} strokeWidth="6" strokeLinecap="round" />
      <path d="M9 27.5 20.5 39" stroke="#e0a83a" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M13.5 35 7.5 41" stroke={INK} strokeWidth="5.5" strokeLinecap="round" />
      <path d="M13.5 35 7.5 41" stroke="#8a3a2a" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="6.5" cy="42" r="2.6" fill="#e0a83a" {...ink} strokeWidth="1.6" />
    </>
  ),
  dash: (
    <>
      <path d="M22 12 36 24 22 36 26 24Z" fill="currentColor" {...ink} />
      <path d="M10 14 28 24 10 34 15 24Z" fill="currentColor" opacity=".55" {...ink} />
      <path d="M5 20h6M3 24h7M5 28h6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </>
  ),
  special: (
    <>
      <path d="M24 5 39 10V23C39 33 32 39.5 24 43 16 39.5 9 33 9 23V10Z" fill="#c99540" {...ink} />
      <path d="M24 9.5 35 13.2V23C35 30.5 30 35.5 24 38.5 18 35.5 13 30.5 13 23V13.2Z" fill="#8a2c3a" />
      <path d="M24 17c3 3 3.6 7.5 0 12-3.6-4.5-3-9 0-12Z M24 29c-4-.5-7-3-8-6.5 3.6-.3 6.6 1.8 8 6.5Z M24 29c4-.5 7-3 8-6.5-3.6-.3-6.6 1.8-8 6.5Z" fill="#ffd98a" />
    </>
  ),
  gem: (
    <>
      <path d="M24 5 37 20 24 43 11 20Z" fill="#59e0d6" {...ink} />
      <path d="M11 20h26M24 5l-5 15 5 23 5-23Z" fill="none" stroke="#1d7f86" strokeWidth="1.3" />
      <path d="M19 9.5 15 18" stroke="#d8fff9" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  // ---- elements (the divine cast)
  lightning: <path d="M27 3 11 27h11l-4 18 19-26H25.5Z" fill="#a9c8ff" {...ink} />,
  fire: (
    <>
      <path d="M24 44c-9 0-14-6-14-13 0-8 6-11 7-19 4 3 5 7 4.5 10 2-2 3-8 1-17 9 5 15 14 15 24 0 9-5 15-13.5 15Z" fill="#ff8a3d" {...ink} />
      <path d="M24 41c-4 0-6.5-3-6.5-6.5 0-4 3-5.5 4-9 3 2.5 4 4.5 3.5 7 1.5-1 2.5-3 2.5-5 2 2 3.5 4.5 3.5 7.5 0 3.8-3 6-7 6Z" fill="#ffd27a" />
    </>
  ),
  water: (
    <>
      <path d="M4 26c5-6 9-6 13 0s8 6 13 0 9-6 14 0v8c-5-6-9-6-14 0s-8 6-13 0-8-6-13 0Z" fill="#4fd2dc" {...ink} />
      <path d="M24 4c5 7 8 11 8 15a8 8 0 0 1-16 0c0-4 3-8 8-15Z" fill="#9be8ee" {...ink} />
    </>
  ),
  shadow: (
    <>
      <path d="M34 8a17 17 0 1 0 6 26A14 14 0 1 1 34 8Z" fill="#b57bff" {...ink} />
      <path d="M12 13 7 4l10 6M36 13l5-9-10 6" fill="#6a3a9a" {...ink} strokeWidth="1.8" />
    </>
  ),
  physical: (
    <path d="M24 4 29 19 44 24 29 29 24 44 19 29 4 24 19 19Z" fill="#ffe998" {...ink} />
  ),
  // ---- currencies
  lotus: (
    <>
      <path d="M24 9c5 5 6 12 0 22-6-10-5-17 0-22Z" fill="#ff9fb0" {...ink} />
      <path d="M24 31C17 30 11 25 9 17c7 0 12 4 15 14Z M24 31c7-1 13-6 15-14-7 0-12 4-15 14Z" fill="#ff6f8a" {...ink} />
      <path d="M24 31c-8 1-14-1-19-6 5-2 12-1 19 6Z M24 31c8 1 14-1 19-6-5-2-12-1-19 6Z" fill="#e8476a" {...ink} />
      <path d="M12 38h24" stroke="#ffd98a" strokeWidth="3" strokeLinecap="round" />
    </>
  ),
  coin: (
    <>
      <circle cx="24" cy="24" r="17" fill="#ffd25a" {...ink} />
      <circle cx="24" cy="24" r="12" fill="none" stroke="#c9902a" strokeWidth="2" />
      <rect x="20.5" y="20.5" width="7" height="7" fill="#7a4a12" transform="rotate(45 24 24)" />
    </>
  ),
  ashtadhatu: (
    <>
      <path d="M17 6h14l10 10v14L31 42H17L7 30V16Z" fill="#c9a27a" {...ink} />
      <path d="M19 11h10l7 7v10l-7 7H19l-7-7V18Z" fill="#8f6a52" />
      <path d="M24 15l2.6 6.4L33 24l-6.4 2.6L24 33l-2.6-6.4L15 24l6.4-2.6Z" fill="#ffe2a8" />
    </>
  ),
  // ---- controls
  pause: <path d="M15 11h6v26h-6zM27 11h6v26h-6z" fill="currentColor" />,
  close: <path d="M13 13 35 35M35 13 13 35" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" />,
  next: <path d="M16 10 34 24 16 38Z" fill="currentColor" />,
  skip: <path d="M8 11 24 24 8 37ZM24 11 38 24 24 37ZM38 11h4v26h-4z" fill="currentColor" />,
  lock: (
    <>
      <path d="M16 21v-5a8 8 0 0 1 16 0v5" fill="none" stroke="currentColor" strokeWidth="4" />
      <rect x="11" y="21" width="26" height="20" rx="3" fill="currentColor" />
      <circle cx="24" cy="30" r="3" fill={INK} />
    </>
  ),
  check: <path d="M10 25 20 35 38 13" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />,
  gear: (
    <path
      fillRule="evenodd"
      fill="currentColor"
      d="M21 4h6l1 5 4 2 4-3 4 4-3 4 2 4 5 1v6l-5 1-2 4 3 4-4 4-4-3-4 2-1 5h-6l-1-5-4-2-4 3-4-4 3-4-2-4-5-1v-6l5-1 2-4-3-4 4-4 4 3 4-2Zm3 13a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z"
    />
  ),
  hand: <path d="M18 24V10a3 3 0 0 1 6 0v11-3a3 3 0 0 1 6 0v4-2a3 3 0 0 1 6 0v12c0 7-5 12-11 12-5 0-8-3-10-7l-5-9a3 3 0 0 1 5-3l3 4" fill="currentColor" {...ink} strokeWidth="1.6" />,
  // ---- weapons (the rack)
  khadga: (
    <>
      <path d="M21.5 4h5l1 29h-7Z" fill="#eef0f4" {...ink} />
      <path d="M24 6v26" stroke="#a9b0bf" strokeWidth="1.4" />
      <path d="M13 33h22" stroke={INK} strokeWidth="6" strokeLinecap="round" />
      <path d="M13 33h22" stroke="#e0a83a" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M24 35v7" stroke={INK} strokeWidth="5.5" strokeLinecap="round" />
      <path d="M24 35v7" stroke="#8a3a2a" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="24" cy="44" r="2.5" fill="#e0a83a" {...ink} strokeWidth="1.5" />
    </>
  ),
  gada: (
    <>
      <path d="M24 22v22" stroke={INK} strokeWidth="6" strokeLinecap="round" />
      <path d="M24 22v22" stroke="#c99540" strokeWidth="3" strokeLinecap="round" />
      <circle cx="24" cy="15" r="11" fill="#e0b04a" {...ink} />
      <path d="M15 12c5 2 13 2 18 0M14 17c6 2 14 2 20 0" fill="none" stroke="#8a5a1a" strokeWidth="1.6" />
      <path d="M24 4V1" stroke={INK} strokeWidth="3" strokeLinecap="round" />
      <path d="M20 9c-1 1-2 3-2 4" stroke="#fff1c4" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  dhanush: (
    <>
      <path d="M14 4c14 6 14 34 0 40" fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round" />
      <path d="M14 4c14 6 14 34 0 40" fill="none" stroke="#c98a3a" strokeWidth="3" strokeLinecap="round" />
      <path d="M14 4v40" stroke="#f3ead2" strokeWidth="1.4" />
      <path d="M8 24h33" stroke={INK} strokeWidth="3.6" strokeLinecap="round" />
      <path d="M8 24h31" stroke="#e8dcc0" strokeWidth="1.6" />
      <path d="M44 24l-7-4v8Z" fill="#eef0f4" {...ink} strokeWidth="1.5" />
    </>
  ),
  chakra: (
    <>
      <path
        fillRule="evenodd"
        d="M24 3l3 5 5-2 1 5 5 1-2 5 5 3-5 3 2 5-5 1-1 5-5-2-3 5-3-5-5 2-1-5-5-1 2-5-5-3 5-3-2-5 5-1 1-5 5 2Zm0 12a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z"
        fill="#eef0f4"
        {...ink}
        transform="translate(0 0.5)"
      />
      <circle cx="24" cy="24.5" r="12" fill="none" stroke="#e0a83a" strokeWidth="2.4" />
    </>
  ),
  urumi: (
    <>
      <path d="M10 40c-2-8 4-14 12-13s13-5 11-11-10-7-14-2c-3 4 0 9 5 8" fill="none" stroke={INK} strokeWidth="5" strokeLinecap="round" />
      <path d="M10 40c-2-8 4-14 12-13s13-5 11-11-10-7-14-2c-3 4 0 9 5 8" fill="none" stroke="#e6eaf2" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M8 42l-3 4" stroke={INK} strokeWidth="5" strokeLinecap="round" />
      <path d="M8 42l-3 4" stroke="#c99540" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M5 39h7" stroke="#e0a83a" strokeWidth="3" strokeLinecap="round" />
    </>
  ),
  katar: (
    <>
      <path d="M21 4h6l2 22h-10Z" fill="#eef0f4" {...ink} />
      <path d="M24 6v19" stroke="#a9b0bf" strokeWidth="1.3" />
      <path d="M15 26v18M33 26v18" stroke={INK} strokeWidth="5.5" strokeLinecap="round" />
      <path d="M15 26v18M33 26v18" stroke="#e0a83a" strokeWidth="2.8" strokeLinecap="round" />
      <path d="M15 26h18M15 37h18" stroke={INK} strokeWidth="4.6" strokeLinecap="round" />
      <path d="M15 26h18M15 37h18" stroke="#c99540" strokeWidth="2.2" strokeLinecap="round" />
    </>
  ),
};

export const ICON_NAMES = Object.keys(PATHS);

/** <Icon name="sword" size="1.6em" />: decorative unless `title` is given. */
export const Icon = memo(function Icon({ name, size = '1em', title, className = '' }) {
  const body = PATHS[name] || PATHS.physical;
  return (
    <svg
      className={`ew-icon ${className}`}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      role={title ? 'img' : undefined}
      aria-label={title || undefined}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {body}
    </svg>
  );
});

/** The cast icon for an element (null -> the plain gem bolt). */
export const castIcon = (element) => (element && PATHS[element] ? element : 'gem');
