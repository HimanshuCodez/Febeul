import { useEffect, useId, useRef } from 'react';
import { ArrowUpRight, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import './ChristmasDecor.css';

const lightColors = [
  ['#ffe8b3', '#efb447'], ['#ffabb2', '#cf394d'],
  ['#e2fff4', '#77c9b7'], ['#ffdfdc', '#ed919b'],
];
const wireY = (x, back = false) => back
  ? 20 + Math.sin(x / 92 + 1.3) * 12
  : 22 + Math.sin(x / 127) * 11 + Math.sin(x / 64) * 4;
const wirePath = back => Array.from({ length: 137 }, (_, index) => {
  const x = index * 10 - 80;
  return `${index ? 'L' : 'M'}${x},${wireY(x, back)}`;
}).join(' ');

export function ChristmasLights() {
  const id = useId().replace(/:/g, '');
  return <div className="christmas-lights" aria-hidden="true">
    <svg viewBox="0 0 1200 78" preserveAspectRatio="none" focusable="false">
      <defs>
        {lightColors.map(([light, color], index) => <radialGradient key={color} id={`${id}-bulb-${index}`} cx="32%" cy="23%" r="85%">
          <stop offset="0" stopColor="#fffdf4" /><stop offset="0.24" stopColor={light} />
          <stop offset="0.78" stopColor={color} /><stop offset="1" stopColor={color} stopOpacity="0.7" />
        </radialGradient>)}
      </defs>
      {[true, false].map(back => <g key={String(back)} opacity={back ? 0.67 : 1}>
        <path d={wirePath(back)} fill="none" stroke={back ? '#426253' : '#173b2c'} strokeWidth={back ? 2 : 3} />
        <path d={wirePath(back)} fill="none" stroke="#a8ba83" strokeOpacity="0.4" strokeWidth="0.7" transform="translate(0,-1)" />
        {Array.from({ length: back ? 10 : 20 }, (_, index) => {
          const x = index * (back ? 124 : 62) + (back ? 35 : 12);
          const colorIndex = (index + (back ? 2 : 0)) % lightColors.length;
          return <g key={index} transform={`translate(${x},${wireY(x, back)}) rotate(${Math.sin(index * 2) * 13})`}>
            <g className="christmas-light" style={{ '--light-color': lightColors[colorIndex][1], animationDelay: `${index * -0.57}s`, animationDuration: `${2.7 + index % 4 * 0.6}s` }}>
              <ellipse cx="0" cy="17" rx="16" ry="21" fill={lightColors[colorIndex][1]} opacity="0.12" />
              <path d="M0 0v7" stroke="#263f32" strokeWidth="2" />
              <rect x="-4.2" y="4" width="8.4" height="6" rx="1.5" fill="#a48c52" />
              <ellipse cx="0" cy="19" rx="6.6" ry="10.5" fill={`url(#${id}-bulb-${colorIndex})`} className="christmas-light-glass" />
              <ellipse cx="-2" cy="15" rx="1.5" ry="3.6" fill="#fffdf4" opacity="0.8" />
            </g>
          </g>;
        })}
      </g>)}
    </svg>
  </div>;
}

export function ChristmasHat() {
  return <svg className="christmas-hat" viewBox="0 0 100 85" aria-hidden="true" focusable="false">
    <path d="M12 60C23 34 39 8 61 9C86 8 87 35 93 43L83 54C74 37 62 32 48 53L39 67Z" fill="#c9394b" />
    <path d="M24 52C37 30 46 18 62 15" fill="none" stroke="#ed6c75" strokeWidth="5" strokeLinecap="round" opacity="0.8" />
    <path d="M14 58Q37 49 62 58L62 69Q36 62 13 71Z" fill="#fdf9ed" stroke="#ebdfc7" strokeWidth="1.5" />
    <circle cx="90" cy="48" r="10" fill="#fdf9ed" /><circle cx="87" cy="45" r="4" fill="white" opacity="0.8" />
  </svg>;
}

function Snowfall() {
  const canvasRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!context) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let width = 0, height = 0, flakes = [], frame = 0, previous = 0;
    const resize = () => {
      width = document.documentElement.clientWidth;
      height = window.innerHeight;
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
      context.setTransform(scale, 0, 0, scale, 0, 0);
      flakes = Array.from({ length: reduced.matches ? 22 : width < 768 ? 54 : 96 }, (_, index) => ({
        x: Math.random() * width, y: Math.random() * height,
        radius: 0.8 + Math.random() * 2.4, speed: 14 + Math.random() * 31,
        phase: Math.random() * Math.PI * 2, drift: 8 + Math.random() * 17,
        alpha: 0.3 + Math.random() * 0.5, crystal: index % 9 === 0,
      }));
    };
    const paint = (time, delta = 0) => {
      context.clearRect(0, 0, width, height);
      for (const flake of flakes) {
        flake.y += flake.speed * delta;
        flake.x += Math.sin(time / 3400 + flake.phase) * flake.drift * delta;
        if (flake.y > height + 10) { flake.y = -10; flake.x = Math.random() * width; }
        if (flake.x > width + 10) flake.x = -10;
        if (flake.x < -10) flake.x = width + 10;
        context.globalAlpha = flake.alpha;
        context.fillStyle = '#fffdf7'; context.strokeStyle = '#e4efeb';
        context.shadowColor = 'rgba(49, 89, 82, 0.65)'; context.shadowBlur = 1.5;
        context.beginPath();
        if (flake.crystal) {
          context.lineWidth = 0.8;
          for (let arm = 0; arm < 3; arm++) {
            const angle = arm * Math.PI / 3 + time / 13000;
            const x = Math.cos(angle) * flake.radius * 1.7, y = Math.sin(angle) * flake.radius * 1.7;
            context.moveTo(flake.x - x, flake.y - y); context.lineTo(flake.x + x, flake.y + y);
          }
          context.stroke();
        } else { context.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2); context.fill(); }
      }
    };
    const animate = time => {
      frame = window.requestAnimationFrame(animate);
      if (previous && time - previous < 32) return;
      const delta = previous ? Math.min((time - previous) / 1000, 0.06) : 0;
      previous = time;
      paint(time, delta);
    };
    const start = () => {
      window.cancelAnimationFrame(frame); previous = 0;
      canvas.dataset.motion = reduced.matches ? 'reduced' : 'falling';
      if (document.hidden) return;
      paint(0);
      if (!reduced.matches) frame = window.requestAnimationFrame(animate);
    };
    const onResize = () => { resize(); start(); };
    onResize();
    window.addEventListener('resize', onResize, { passive: true });
    document.addEventListener('visibilitychange', start);
    reduced.addEventListener('change', onResize);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', start);
      reduced.removeEventListener('change', onResize);
    };
  }, []);
  return <canvas ref={canvasRef} className="christmas-snowfall" aria-hidden="true" />;
}

export function ChristmasAtmosphere() {
  return <>
    <Snowfall />
    <section className="christmas-welcome" aria-label="Christmas at Febeul">
      <div className="christmas-welcome-inner">
        <div className="christmas-welcome-mark" aria-hidden="true"><Sparkles size={24} strokeWidth={1.1} /></div>
        <div className="christmas-welcome-copy">
          <p className="christmas-eyebrow">A little festive. A little Febeul.</p>
          <h2>Wrapped in holiday magic<span aria-hidden="true">.</span></h2>
        </div>
        <div className="christmas-welcome-actions">
          <Link to="/products" className="christmas-collection-link">Unwrap your favourites <ArrowUpRight size={15} /></Link>
        </div>
      </div>
    </section>
  </>;
}
