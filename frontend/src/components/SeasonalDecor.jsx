import { useEffect, useRef } from 'react';
import { ChristmasAtmosphere, ChristmasHat, ChristmasLights } from './ChristmasDecor';
import { getStorefrontTheme } from '../../../shared/storefrontTheme.js';
import './SeasonalDecor.css';

function Motif({ kind, ...props }) {
  return <svg viewBox="0 0 48 48" fill="none" focusable="false" {...props}>
    {kind === 'star' && <>
      <path d="m24 3 5.5 14 15 1-11.5 10 3.5 15L24 35l-12.5 8L15 28 3.5 18l15-1Z" fill="currentColor" />
      <path d="m24 10 2 11 11-1-10 5 5 10-8-8-8 8 5-10-10-5 11 1Z" fill="#fff8d6" opacity=".45" />
    </>}
    {kind === 'bat' && <>
      <path d="M4 9C1 24 5 34 11 39c1-8 6-8 10-4h6c4-4 9-4 10 4 6-5 10-15 7-30-5 8-9 10-15 11l-2-6-3 3-3-3-2 6C13 19 9 17 4 9Z" fill="currentColor" />
      <path d="M22 25h1m3 0h1" stroke="#ffdc93" strokeWidth="2.5" strokeLinecap="round" />
    </>}
    {kind === 'pumpkin' && <>
      <path d="M25 13q-4-8 4-10" stroke="#7eae79" strokeWidth="4" strokeLinecap="round" />
      <ellipse cx="24" cy="28" rx="21" ry="17" fill="currentColor" />
      <ellipse cx="24" cy="28" rx="10" ry="17" stroke="#914325" strokeWidth="1.5" opacity=".45" />
      <path d="m12 26 6-6 3 7Zm15 1 3-7 6 6ZM14 32l6 3 4-2 4 2 6-3q-8 12-20 0" fill="#452136" />
    </>}
    {kind === 'splash' && <>
      <path d="m25 2 5 10 11-4-3 12 9 6-12 5 2 13-12-7-9 9-3-14-12-4 11-8L7 8l13 5Z" fill="currentColor" />
      <circle cx="23" cy="24" r="8" fill="#fff5df" opacity=".35" />
    </>}
    {kind === 'diya' && <>
      <path d="M24 2C14 14 17 20 24 23c9-5 9-12 0-21" fill="#ffc866" />
      <path d="M24 12c-5 6-4 9 0 11 4-3 4-7 0-11" fill="#fff5c8" />
      <path d="M3 27q21-11 42 0-4 18-21 18T3 27" fill="currentColor" />
      <ellipse cx="24" cy="27" rx="21" ry="5" fill="#ffcf7b" />
      <path d="M9 33q15 9 30 0M17 39h14" stroke="#ffda93" strokeWidth="1.5" />
    </>}
  </svg>;
}

export function SeasonalHeaderDecor({ theme }) {
  if (theme === 'christmas') return <ChristmasLights />;
  const design = getStorefrontTheme(theme);
  if (!design) return null;
  return <div className={`seasonal-garland seasonal-garland--${theme}`} aria-hidden="true">
    <svg viewBox="0 0 1200 64" preserveAspectRatio="xMidYMin slice" focusable="false">
      {theme !== 'holi' && <path d="M-20 5Q80 42 180 6T380 6T580 6T780 6T980 6T1180 6l40 6" stroke={design.accent} strokeWidth="1.3" opacity=".6" />}
      {Array.from({ length: 18 }, (_, index) => {
        const x = index * 72 - 12, y = 9 + Math.sin(index * 1.1) * 7;
        const color = design.colors[index % design.colors.length];
        const kind = theme === 'halloween' ? (index % 3 ? 'bat' : 'pumpkin') : theme === 'holi' ? 'splash' : theme === 'diwali' ? 'diya' : 'star';
        return <g key={index} transform={`translate(${x},${y})`}>
          {theme !== 'holi' && <path d="M0-12v18" stroke={design.accent} strokeWidth="1" opacity=".6" />}
          {theme === 'diwali' && <g fill="#f7a23f" opacity=".8">
            <circle cx="-13" cy="2" r="5" /><circle cx="-19" cy="-2" r="4" /><circle cx="-7" cy="4" r="4" />
          </g>}
          <Motif kind={kind} x="-12" y="4" width={theme === 'holi' ? 37 : 24} height={theme === 'holi' ? 37 : 24} style={{ color }} className="seasonal-garland-mark" />
          {theme === 'holi' && <circle cx="29" cy="9" r="3" fill={color} opacity=".55" />}
        </g>;
      })}
    </svg>
  </div>;
}

export function SeasonalLogoDecor({ theme }) {
  if (theme === 'christmas') return <ChristmasHat />;
  const design = getStorefrontTheme(theme);
  if (!design) return null;
  return <Motif aria-hidden="true" className={`seasonal-logo-mark seasonal-logo-mark--${theme}`} style={{ color: design.accent }} kind={theme === 'halloween' ? 'pumpkin' : theme === 'holi' ? 'splash' : theme === 'diwali' ? 'diya' : 'star'} />;
}

function FloatingDecor({ theme, design }) {
  const ref = useRef(null);
  useEffect(() => {
    const update = () => { if (ref.current) ref.current.dataset.paused = String(document.hidden); };
    update(); document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return <div ref={ref} className={`seasonal-atmosphere seasonal-atmosphere--${theme}`} data-theme={theme} aria-hidden="true">
    {Array.from({ length: theme === 'halloween' ? 24 : 38 }, (_, index) => {
      const color = design.colors[index % design.colors.length];
      return <span key={index} className="seasonal-particle" style={{
        left: `${(index * 37.31 + 4) % 100}%`, top: `${(index * 29.7) % 100}%`, color,
        '--particle-color': color, '--drift': `${index % 2 ? 42 : -38}px`,
        '--spin': `${index % 2 ? 270 : -180}deg`,
        animationDuration: `${15 + index % 8 * 2}s`, animationDelay: `${-index * 2.17}s`,
      }}>
        {theme === 'halloween' ? <Motif kind={index % 3 ? 'star' : 'bat'} />
          : theme === 'diwali' || (theme === 'new-year' && index % 5 === 0) ? <Motif kind="star" />
            : <i />}
      </span>;
    })}
  </div>;
}

export function SeasonalAtmosphere({ theme }) {
  if (theme === 'christmas') return <ChristmasAtmosphere />;
  const design = getStorefrontTheme(theme);
  return design ? <FloatingDecor key={theme} theme={theme} design={design} /> : null;
}
