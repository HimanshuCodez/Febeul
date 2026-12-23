/* eslint-disable react/prop-types -- The admin shell supplies the authenticated token. */
import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Check, ExternalLink, Flame, Ghost, LoaderCircle, Paintbrush, Palette, RefreshCw, Sparkles, Star } from 'lucide-react';
import { toast } from 'react-toastify';
import { backendUrl } from '../App';
import { getStorefrontTheme, isStorefrontTheme, resolveStorefrontTheme, STOREFRONT_THEMES } from '../../../shared/storefrontTheme.js';

function ThemePreview({ theme }) {
  const Mark = { 'new-year': Star, halloween: Ghost, holi: Paintbrush, diwali: Flame }[theme.id];
  return <div className="overflow-hidden rounded-xl border border-gray-200" aria-hidden="true">
    <div style={{ background: theme.top }} className="h-4" />
    <div className="relative flex h-24 items-center justify-center" style={{ background: theme.main }}>
      <div className="absolute inset-x-0 top-2 flex justify-around">
        {Array.from({ length: 10 }, (_, index) => Mark
          ? <Mark key={index} size={16} fill="currentColor" style={{ color: theme.colors[index % theme.colors.length], transform: `translateY(${index % 3 * 3}px)` }} />
          : <span key={index} className="mt-1 h-3 w-2 rounded-full" style={{ background: theme.colors[index % theme.colors.length], boxShadow: `0 0 8px ${theme.colors[index % theme.colors.length]}`, transform: `translateY(${index % 3 * 3}px)` }} />)}
      </div>
      <span className="mt-3 font-serif text-3xl italic tracking-wide" style={{ color: theme.ink }}>Febeul</span>
      <span className="absolute bottom-2 right-3 text-xs font-medium" style={{ color: theme.ink }}>{theme.effect}</span>
    </div>
    <div className="flex justify-center gap-5 py-2" style={{ background: theme.nav }}>
      {[1, 2, 3, 4].map(value => <span key={value} className="h-1 w-9 rounded-full bg-white/50" />)}
    </div>
    <div className="relative grid grid-cols-3 gap-3 p-4" style={{ background: theme.page }}>
      {theme.colors.slice(0, 3).map(color => <div key={color} className="h-14 rounded-lg" style={{ background: color, opacity: .4 }} />)}
      <Sparkles className="absolute right-7 top-6" style={{ color: theme.heading }} size={20} />
    </div>
  </div>;
}

export default function Themes({ token }) {
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(null);
  const [issue, setIssue] = useState('');
  const load = useCallback(async signal => {
    setLoading(true); setIssue('');
    try {
      const { data } = await axios.get(`${backendUrl}/api/cms/themeSettings`, { signal, timeout: 10000 });
      if (!data.success || !isStorefrontTheme(data.content)) throw new Error('Could not load storefront themes. Please retry.');
      setSettings(resolveStorefrontTheme(data.content));
    } catch (error) {
      if (!axios.isCancel(error) && !signal?.aborted) setIssue('Could not load storefront themes. Please retry.');
    } finally { if (!signal?.aborted) setLoading(false); }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const saveTheme = async activeTheme => {
    if (!settings || saving || loading) return;
    setSaving(activeTheme); setIssue('');
    try {
      const { data } = await axios.post(`${backendUrl}/api/cms`, { name: 'themeSettings', content: { activeTheme } }, { headers: { token }, timeout: 10000 });
      if (!data.success || !isStorefrontTheme(data.content)) throw new Error('Could not save the theme. Please retry.');
      const confirmed = resolveStorefrontTheme(data.content);
      setSettings(confirmed);
      toast.success(confirmed.activeTheme === 'none' ? 'Normal theme restored.' : `${getStorefrontTheme(confirmed.activeTheme).label} theme activated.`);
    } catch {
      setIssue('Could not confirm the theme update. Refresh to check the saved setting, then retry.');
      toast.error('Could not confirm the theme update.');
    } finally { setSaving(null); }
  };
  const active = getStorefrontTheme(settings?.activeTheme);

  return <main className="mx-auto max-w-6xl">
    <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
      <div>
        <div className="mb-3 inline-flex items-center gap-2 text-sm font-medium text-gray-500"><Palette size={17} /> Storefront appearance</div>
        <h1 className="text-3xl font-semibold tracking-tight text-gray-900">Themes</h1>
        <p className="mt-2 text-base text-gray-500">Dress your storefront for the occasion. Turn on a theme whenever your event begins.</p>
      </div>
      <button type="button" onClick={() => void load()} disabled={loading || !!saving} className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 disabled:opacity-50">
        <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Refresh
      </button>
    </div>
    {issue && <div role="alert" className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{issue}</div>}
    <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-gray-200 bg-white p-5">
      <div>
        <p role="status" className="font-semibold text-gray-900">{loading ? 'Loading themes...' : saving ? 'Saving theme...' : settings ? `${active?.label || 'Normal'} theme is active` : 'Themes unavailable'}</p>
        <p className="mt-1 text-sm text-gray-500">One theme can be active at a time. Turning it off restores the normal design.</p>
      </div>
      {active && <button type="button" onClick={() => saveTheme('none')} disabled={loading || !!saving} className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-700 disabled:opacity-50">Restore normal theme</button>}
    </div>
    <div className="grid gap-6 lg:grid-cols-2">
      {STOREFRONT_THEMES.map(theme => {
        const enabled = settings?.activeTheme === theme.id;
        return <section key={theme.id} aria-labelledby={`${theme.id}-theme-title`} className={`flex flex-col rounded-2xl border bg-white p-5 shadow-sm sm:p-6 ${enabled ? 'border-emerald-600 ring-1 ring-emerald-600' : 'border-gray-200'}`}>
          <ThemePreview theme={theme} />
          <div className="mb-2 mt-5 flex items-center justify-between gap-4">
            <h2 id={`${theme.id}-theme-title`} className="text-2xl font-semibold text-gray-900">{theme.label} theme</h2>
            <button type="button" role="switch" aria-label={`${theme.label} theme`} aria-describedby={`${theme.id}-theme-description`} aria-checked={enabled} onClick={() => saveTheme(enabled ? 'none' : theme.id)} disabled={loading || !!saving || !settings} className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-700 disabled:cursor-wait disabled:opacity-50 ${enabled ? 'bg-emerald-700' : 'bg-gray-300'}`}>
              <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full bg-white shadow-sm transition-transform ${enabled ? 'translate-x-7' : 'translate-x-1'}`}>
                {(saving === theme.id || (saving === 'none' && enabled)) ? <LoaderCircle size={14} className="animate-spin text-emerald-800" /> : enabled ? <Check size={14} className="text-emerald-800" /> : null}
              </span>
            </button>
          </div>
          <p id={`${theme.id}-theme-description`} className="flex-1 text-base leading-7 text-gray-500">{theme.description}</p>
          <p className="mt-4 text-sm font-medium text-gray-700">Themed navbar across the site. Effects on the homepage only.</p>
        </section>;
      })}
    </div>
    <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gray-100/70 px-5 py-4">
      <p className="text-sm text-gray-500">Saved automatically. Open storefront tabs update on focus or within 15 seconds.</p>
      <a href="https://www.febeul.com" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800">View storefront <ExternalLink size={14} /></a>
    </div>
  </main>;
}
