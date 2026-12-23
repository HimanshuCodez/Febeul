/* eslint-disable react/prop-types -- The admin shell supplies the authenticated token. */
import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { ExternalLink, LoaderCircle, Palette, RefreshCw, Snowflake } from 'lucide-react';
import { toast } from 'react-toastify';
import { backendUrl } from '../App';
import { isStorefrontTheme } from '../../../shared/storefrontTheme.js';

function ThemePreview({ enabled }) {
  return <div className="overflow-hidden rounded-xl border border-gray-200" aria-hidden="true">
    <div style={{ background: enabled ? '#592331' : '#171717' }} className="h-5" />
    <div className="relative flex h-24 items-center justify-center" style={{ background: enabled ? 'linear-gradient(110deg,#10362c,#26523c,#10362c)' : '#f9aeaf' }}>
      {enabled && <div className="absolute inset-x-0 top-3 flex justify-around border-t border-[#aab38b66]">
        {Array.from({ length: 12 }, (_, index) => <span key={index} className="mt-1 h-3 w-2 rounded-full" style={{ background: ['#f5ce87', '#ee7d87', '#a8ded0'][index % 3], boxShadow: `0 0 9px ${['#f5ce87', '#ee7d87', '#a8ded0'][index % 3]}` }} />)}
      </div>}
      <span className="mt-3 font-serif text-3xl italic tracking-wide" style={{ color: enabled ? '#fff8e8' : '#602b3a' }}>Febeul</span>
    </div>
    <div className="flex justify-center gap-5 py-2" style={{ background: enabled ? '#102f27' : '#111111' }}>
      {[1, 2, 3, 4].map(value => <span key={value} className="h-1 w-9 rounded-full bg-white/50" />)}
    </div>
    <div className="relative grid grid-cols-3 gap-3 p-5" style={{ background: enabled ? '#f9f4e8' : '#fff8fa' }}>
      {[1, 2, 3].map(value => <div key={value} className="h-16 rounded-lg" style={{ background: enabled ? ['#d5dfd2', '#e9d3ce', '#e8ddc6'][value - 1] : '#f2d7dd' }} />)}
      {enabled && <Snowflake className="absolute right-7 top-7 text-white" size={20} />}
    </div>
  </div>;
}

export default function Themes({ token }) {
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [issue, setIssue] = useState('');
  const load = useCallback(async signal => {
    setLoading(true); setIssue('');
    try {
      const { data } = await axios.get(`${backendUrl}/api/cms/themeSettings`, { signal, timeout: 10000 });
      if (!data.success || !isStorefrontTheme(data.content)) throw new Error('Could not load storefront themes. Please retry.');
      setSettings(data.content);
    } catch (error) {
      if (!axios.isCancel(error) && !signal?.aborted) setIssue('Could not load storefront themes. Please retry.');
    } finally { if (!signal?.aborted) setLoading(false); }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const toggleChristmas = async () => {
    if (!settings || saving || loading) return;
    setSaving(true); setIssue('');
    try {
      const { data } = await axios.post(`${backendUrl}/api/cms`, { name: 'themeSettings', content: { christmasEnabled: !settings.christmasEnabled } }, { headers: { token }, timeout: 10000 });
      if (!data.success || !isStorefrontTheme(data.content)) throw new Error('Could not save the theme. Please retry.');
      setSettings(data.content);
      toast.success(data.content.christmasEnabled ? 'Christmas theme activated.' : 'Normal theme restored.');
    } catch {
      setIssue('Could not confirm the theme update. Refresh to check the saved setting, then retry.');
      toast.error('Could not confirm the theme update.');
    } finally { setSaving(false); }
  };
  const enabled = settings?.christmasEnabled === true;

  return <main className="mx-auto max-w-5xl">
    <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
      <div>
        <div className="mb-3 inline-flex items-center gap-2 text-sm font-medium text-gray-500"><Palette size={17} /> Storefront appearance</div>
        <h1 className="text-3xl font-semibold tracking-tight text-gray-900">Themes</h1>
        <p className="mt-2 text-base text-gray-500">Choose the look of your storefront.</p>
      </div>
      <button type="button" onClick={() => void load()} disabled={loading || saving} className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 disabled:opacity-50">
        <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Refresh
      </button>
    </div>
    {issue && <div role="alert" className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{issue}</div>}
    <section aria-labelledby="christmas-theme-title" className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
      <div className="grid gap-8 p-5 sm:p-8 lg:grid-cols-2 lg:items-center">
        <ThemePreview enabled={enabled} />
        <div>
          <div className="mb-4 inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800"><Snowflake size={14} /> Seasonal collection</div>
          <div className="flex items-center justify-between gap-5">
            <h2 id="christmas-theme-title" className="text-2xl font-semibold text-gray-900">Christmas theme</h2>
            <button type="button" role="switch" aria-label="Christmas theme" aria-checked={enabled} onClick={toggleChristmas} disabled={loading || saving || !settings} className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-700 disabled:cursor-wait disabled:opacity-50 ${enabled ? 'bg-emerald-700' : 'bg-gray-300'}`}>
              <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full bg-white shadow-sm transition-transform ${enabled ? 'translate-x-7' : 'translate-x-1'}`}>
                {saving && <LoaderCircle size={14} className="animate-spin text-emerald-800" />}
              </span>
            </button>
          </div>
          <p className="mt-3 text-base leading-7 text-gray-500">Festive navbar, glowing string lights and a Santa hat across the site, with snowfall on the homepage.</p>
          <p className="mt-3 text-sm font-medium text-gray-700">Turn it off to restore the normal site design.</p>
          <div className="mt-6 flex items-center gap-2 text-sm text-gray-600" role="status">
            <span className={`h-2 w-2 rounded-full ${enabled ? 'bg-emerald-500' : 'bg-gray-400'}`} />
            {loading ? 'Loading theme…' : saving ? 'Saving…' : enabled ? 'Christmas theme is active' : 'Normal theme is active'}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 bg-gray-50/60 px-5 py-4 sm:px-8">
        <p className="text-sm text-gray-500">Saved automatically. Open storefront tabs update on focus or within 15 seconds.</p>
        <a href="https://www.febeul.com" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800">View storefront <ExternalLink size={14} /></a>
      </div>
    </section>
  </main>;
}
