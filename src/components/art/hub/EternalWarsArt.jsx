// Eternal Wars cover + app icon for the hub. The cover is the painted key art (concept 12: the prince on a broken ledge between an
// Asura lord and Indra, the realms stacked behind), served from public/art/eternal-wars/cover.webp and sliced to any frame: a 16:9
// card shows the whole scene, a 2:3 poster keeps the prince in the middle. Under the picture a flat painted stand-in (dusk sky, the
// light beam, the ledge and the prince's silhouette) shows while it loads or if it cannot. The icon is the prince's painted face.
import { memo } from 'react';
import { CoverSvg, IconSvg, f, useUid } from './kit.jsx';

const COVER_SRC = '/art/eternal-wars/cover.webp';
const ICON_SRC = '/art/eternal-wars/icon.webp';

/** The stand-in painting in a 1080 x 720 box (the picture's own size). */
function StandIn({ u }) {
  return (
    <>
      <defs>
        <linearGradient id={u + 'sky'} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2a1a4f" />
          <stop offset=".45" stopColor="#8a4a8f" />
          <stop offset=".72" stopColor="#e88a7a" />
          <stop offset="1" stopColor="#3a1f45" />
        </linearGradient>
        <linearGradient id={u + 'beam'} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe998" stopOpacity=".9" />
          <stop offset="1" stopColor="#ffce94" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="1080" height="720" fill={`url(#${u}sky)`} />
      <path d="M520 0h40l30 560H490Z" fill={`url(#${u}beam)`} opacity=".55" />
      {/* the stacked realms: floating island bands */}
      {[[420, '#5a3a6f'], [480, '#4a2f5f'], [545, '#3a2450']].map(([y, c], i) => (
        <path key={y} d={`M0 ${y}C180 ${y - 18} 320 ${y + 10} 540 ${y - 6}S900 ${y + 12} 1080 ${y - 10}V${y + 40}H0Z`} fill={c} opacity={f(0.8 - i * 0.1)} />
      ))}
      {/* the ledge and the prince */}
      <path d="M380 650 420 610h240l40 40-20 70H400Z" fill="#2a1a2e" />
      <path d="M540 360c14 0 22 12 22 26s-8 24-22 24-22-10-22-24 8-26 22-26Zm-34 64h68l18 92-14 4-10 98h-22l-6-80-6 80h-22l-10-98-14-4Z" fill="#1c1024" />
      <path d="M520 470 470 640" stroke="#e8e0d0" strokeWidth="6" strokeLinecap="round" />
    </>
  );
}

function EternalWarsCoverBase({ className, title }) {
  const u = useUid();
  return (
    <CoverSvg className={className} title={title || undefined} vb="0 0 1080 720">
      <StandIn u={u} />
      <image href={COVER_SRC} x="0" y="0" width="1080" height="720" preserveAspectRatio="xMidYMid slice" />
    </CoverSvg>
  );
}
export const EternalWarsCover = memo(EternalWarsCoverBase);

function EternalWarsIconBase({ size = 64, title, className, rounded }) {
  const u = useUid();
  return (
    <IconSvg size={size} title={title} className={className} rounded={rounded} uid={u}>
      <defs>
        <linearGradient id={u + 'bg'} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8a4a8f" />
          <stop offset="1" stopColor="#18152f" />
        </linearGradient>
      </defs>
      <rect width="128" height="128" fill={`url(#${u}bg)`} />
      <path d="M64 30c12 0 20 10 20 24s-8 26-20 26-20-12-20-26 8-24 20-24Zm-40 98c4-26 20-40 40-40s36 14 40 40Z" fill="#2a1a2e" />
      <image href={ICON_SRC} x="0" y="0" width="128" height="128" preserveAspectRatio="xMidYMid slice" />
      <rect x="3" y="3" width="122" height="122" rx={rounded ? 25 : 2} fill="none" stroke="#ffce94" strokeOpacity=".55" strokeWidth="3" />
    </IconSvg>
  );
}
export const EternalWarsIcon = memo(EternalWarsIconBase);
