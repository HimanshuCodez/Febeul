import { lazy, Suspense } from 'react';

const DetailedLoader = lazy(() => import('./Loader'));

export default function RouteLoader() {
  return <Suspense fallback={
    <div role="status" aria-label="Loading FEBEUL" className="fixed inset-0 z-[9999] flex flex-col items-center justify-center gap-6 bg-[#fdf5f5]">
      <strong aria-hidden="true" style={{ font: '700 clamp(48px, 12vw, 92px) Georgia, serif', letterSpacing: '.08em', color: '#e07f82' }}>FEBEUL</strong>
      <span aria-hidden="true" className="h-8 w-8 rounded-full border-2 border-[#f9aeaf55] border-t-[#e07f82] motion-safe:animate-spin" />
    </div>
  }><DetailedLoader /></Suspense>;
}
