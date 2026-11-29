/* eslint-disable react/prop-types */
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import { Crown, RefreshCcw, Save, Upload } from 'lucide-react';
import { DEFAULT_LUXE_POPUP, LUXE_POPUP_COLOR_FIELDS, LUXE_POPUP_ICONS, LUXE_POPUP_SIZE_FIELDS, LUXE_POPUP_TEXT_FIELDS, isLuxePopupMediaSource, luxePopupFontUrl, resolveLuxePopup, validateLuxePopup } from '../../../shared/luxePopup.js';
import { LUXE_FONT_GROUPS } from '../../../shared/luxeAppearance.js';
import { CMS_BANNER_TYPES, CMS_BANNER_UPLOAD_HINT, validateCmsUpload } from '../../../shared/cmsUploads.js';
import LuxePopupPreview from '../components/LuxePopupPreview';

const backendUrl = import.meta.env.VITE_BACKEND_URL;
const storefrontUrl = import.meta.env.VITE_FRONTEND_URL || (import.meta.env.DEV ? `${window.location.protocol}//${window.location.hostname}:5173` : 'https://www.febeul.com');
const inputClass = 'mt-1.5 min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-pink-400 focus:ring-2 focus:ring-pink-100';
const sectionClass = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6';
const mediaPreview = value => isLuxePopupMediaSource(value) ? new URL(value, storefrontUrl).href : '';

export default function LuxePopup({ token }) {
  const [content, setContent] = useState(() => structuredClone(DEFAULT_LUXE_POPUP));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState('');
  const [dirty, setDirty] = useState(false);
  const [memberPreview, setMemberPreview] = useState(false);
  const [membershipPrice, setMembershipPrice] = useState(129);
  const [reduceMotion, setReduceMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const uploadRequest = useRef(null);
  const previewId = useId();
  const fontUrl = luxePopupFontUrl(content);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduceMotion(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (!fontUrl) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = fontUrl;
    document.head.appendChild(link);
    return () => link.remove();
  }, [fontUrl]);
  const load = useCallback(async signal => {
    setLoading(true); setError('');
    try {
      const { data } = await axios.get(`${backendUrl}/api/cms/luxePopup`, { signal });
      if (!data.success) throw new Error(data.message || 'Could not load the Luxe popup.');
      setContent(resolveLuxePopup(data.content)); setDirty(false);
    } catch (issue) { if (!axios.isCancel(issue)) setError(issue.response?.data?.message || issue.message); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    axios.get(`${backendUrl}/api/cms/siteSettings`, { signal: controller.signal })
      .then(({ data }) => { if (data.success && data.content?.membershipPrice != null) setMembershipPrice(data.content.membershipPrice); })
      .catch(() => {});
    return () => { controller.abort(); uploadRequest.current?.abort(); };
  }, [load]);
  const update = (key, value) => { setContent(current => ({ ...current, [key]: value })); setDirty(true); };
  const updateAppearance = (key, value) => { setContent(current => ({ ...current, appearance: { ...current.appearance, [key]: value } })); setDirty(true); };
  const updateBenefit = (index, key, value) => { setContent(current => ({ ...current, benefits: current.benefits.map((benefit, position) => position === index ? { ...benefit, [key]: value } : benefit) })); setDirty(true); };

  const upload = async (event, key, onUploaded) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    const issue = !CMS_BANNER_TYPES.includes(file.type) ? 'Choose a JPG, PNG, WebP or GIF.' : validateCmsUpload(file);
    if (issue) { toast.error(issue); return; }
    setUploading(key);
    const controller = new AbortController();
    uploadRequest.current = controller;
    const formData = new FormData(); formData.append('image', file);
    try {
      const { data } = await axios.post(`${backendUrl}/api/cms/upload`, formData, { headers: { token }, signal: controller.signal, timeout: 150000 });
      if (!data.success || !isLuxePopupMediaSource(data.imageUrl)) throw new Error(data.message || 'Media upload failed.');
      onUploaded(data.imageUrl);
      toast.success('Upload complete. Save the popup to publish.');
    } catch (issue) { if (!axios.isCancel(issue)) toast.error(issue.response?.data?.message || issue.message); }
    finally { if (!controller.signal.aborted) setUploading(''); }
  };
  const save = async event => {
    event.preventDefault();
    let normalized;
    try { normalized = validateLuxePopup(content); }
    catch (issue) { toast.error(issue.message); return; }
    setSaving(true);
    try {
      const { data } = await axios.post(`${backendUrl}/api/cms`, { name: 'luxePopup', content: normalized }, { headers: { token } });
      if (!data.success) throw new Error(data.message || 'Could not save the Luxe popup.');
      setContent(validateLuxePopup(data.content)); setDirty(false);
      toast.success('Luxe popup saved. Refresh the storefront to see your changes.');
    } catch (issue) { toast.error(issue.response?.data?.message || issue.message); }
    finally { setSaving(false); }
  };
  const mediaField = (key, label, value, change) => <div className="min-w-0 space-y-2">
    <label className="block text-xs font-semibold text-slate-600" htmlFor={`popup-media-${key}`}>{label}</label>
    <input id={`popup-media-${key}`} value={value} onChange={event => change(event.target.value)} placeholder="https://… or /image.gif" className={inputClass} />
    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700"><Upload size={14} />{uploading === key ? 'Uploading…' : 'Upload image / GIF'}<input aria-label={`Upload ${label}`} type="file" accept={CMS_BANNER_TYPES.join(',')} className="sr-only" onChange={event => upload(event, key, change)} /></label>
    {value && <button type="button" onClick={() => change('')} className="ml-3 text-xs text-rose-600 underline">Remove {label.toLowerCase()}</button>}
  </div>;
  const textFields = member => LUXE_POPUP_TEXT_FIELDS.filter(([key]) => key.startsWith('member') || key === 'activeMemberLabel' ? member : !member).map(([key, label, , max]) => <label key={key} className={'block min-w-0 text-xs font-semibold text-slate-600 ' + (key.toLowerCase().includes('description') ? 'sm:col-span-2' : '')}>{label}{key.toLowerCase().includes('description') ? <textarea rows={3} maxLength={max} value={content[key]} onChange={event => update(key, event.target.value)} className={inputClass} /> : <input maxLength={max} value={content[key]} onChange={event => update(key, event.target.value)} className={inputClass} />}</label>);
  if (loading) return <p role="status" className="py-20 text-center">Loading Luxe popup…</p>;
  if (error) return <section className={sectionClass}><p role="alert" className="text-rose-600">{error}</p><button type="button" onClick={() => load()} className="mt-4 flex items-center gap-2"><RefreshCcw size={16} />Retry</button></section>;
  const previewContent = { ...content, image: mediaPreview(content.image), stillImage: mediaPreview(content.stillImage), benefits: content.benefits.map(benefit => ({ ...benefit, image: mediaPreview(benefit.image) })) };

  return <form onSubmit={save} className="mx-auto min-w-0 max-w-6xl space-y-6">
    <header className="sticky top-0 z-20 flex flex-wrap items-start justify-between gap-4 bg-slate-50/95 py-4 backdrop-blur">
      <div><p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-pink-600"><Crown size={18} />Marketing &amp; content</p><h1 className="text-2xl font-semibold text-slate-900">Luxe Popup</h1><p className="mt-2 max-w-xl text-sm text-slate-500">Edit the “Your VIP era starts here” membership popup on the home page.</p><a href={`#${previewId}`} className="mt-2 inline-block text-xs font-semibold text-pink-600 underline">View live preview</a></div>
      <button type="submit" disabled={saving || !!uploading || !dirty} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"><Save size={17} />{saving ? 'Saving…' : 'Save Luxe popup'}</button>
    </header>
    <fieldset disabled={saving || !!uploading} className="min-w-0 space-y-5">
      <section className={sectionClass}><h2 className="text-base font-semibold">Visibility &amp; timing</h2><div className="mt-4 flex flex-wrap gap-6">{[['enabled', 'Show Luxe popup'], ['autoOpen', 'Open automatically']].map(([key, label]) => <label key={key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={content[key]} onChange={event => update(key, event.target.checked)} className="h-4 w-4 accent-pink-600" />{label}</label>)}</div><label className="mt-4 block max-w-xs text-xs font-semibold text-slate-600">Open after (seconds)<input type="number" min="0" max="120" step="0.1" value={content.autoOpenDelaySeconds} onChange={event => update('autoOpenDelaySeconds', event.target.value === '' ? '' : Number(event.target.value))} className={inputClass} /></label><p className="mt-3 text-xs leading-relaxed text-slate-500">The delay starts after cookie choices are made. Turning off automatic opening keeps the floating membership button available.</p></section>
      <section className={sectionClass}><h2 className="text-base font-semibold">Artwork &amp; GIFs</h2><p className="mt-2 text-xs leading-relaxed text-slate-500">Upload your animation and a matching still image. The still image appears when animations are paused or the visitor prefers reduced motion. Images fill the artwork panel.</p><p className="mt-2 text-xs text-slate-500">{CMS_BANNER_UPLOAD_HINT}</p><div className="mt-5 grid min-w-0 gap-5 sm:grid-cols-2">{mediaField('image', 'Artwork GIF/image', content.image, value => update('image', value))}{mediaField('stillImage', 'Paused artwork image', content.stillImage, value => update('stillImage', value))}</div></section>
      <section className={sectionClass}><h2 className="text-base font-semibold">Fonts &amp; text sizes</h2><div className="mt-4 grid min-w-0 gap-4 sm:grid-cols-2">{[['headingFont', 'Popup heading font'], ['bodyFont', 'Popup body and button font']].map(([key, label]) => <label key={key} className="text-xs font-semibold text-slate-600">{label}<select value={content.appearance[key]} onChange={event => updateAppearance(key, event.target.value)} className={inputClass}><option value="">Use website theme font</option>{Object.entries(LUXE_FONT_GROUPS).map(([group, fonts]) => <optgroup key={group} label={group}>{fonts.map(font => <option key={font}>{font}</option>)}</optgroup>)}</select></label>)}</div><div className="mt-4 grid gap-4 sm:grid-cols-3">{LUXE_POPUP_SIZE_FIELDS.map(([key, label, , min, max]) => <label key={key} className="text-xs font-semibold text-slate-600">{label}<input type="number" min={min} max={max} value={content.appearance[key]} onChange={event => updateAppearance(key, event.target.value === '' ? '' : Number(event.target.value))} className={inputClass} /></label>)}</div></section>
      <details open className={sectionClass}><summary className="cursor-pointer text-base font-semibold">Popup text &amp; buttons</summary><div className="mt-5 grid min-w-0 gap-4 sm:grid-cols-2">{textFields(false)}</div><p className="mt-4 text-xs text-slate-500">The live membership price comes from <Link to="/configurations" className="text-pink-600 underline">Configurations</Link>.</p></details>
      <details className={sectionClass}><summary className="cursor-pointer text-base font-semibold">Text for existing Luxe members</summary><div className="mt-5 grid min-w-0 gap-4 sm:grid-cols-2">{textFields(true)}</div></details>
      <details open className={sectionClass}><summary className="cursor-pointer text-base font-semibold">Six membership benefits</summary><div className="mt-5 grid min-w-0 gap-4 md:grid-cols-2">{content.benefits.map((benefit, index) => <section key={index} aria-label={`Popup benefit ${index + 1}`} className="min-w-0 space-y-3 rounded-xl border border-slate-100 bg-slate-50 p-4"><h3 className="text-sm font-semibold">Benefit {index + 1}</h3><label className="block text-xs font-semibold text-slate-600">Benefit title<input value={benefit.title} maxLength={80} onChange={event => updateBenefit(index, 'title', event.target.value)} className={inputClass} /></label><label className="block text-xs font-semibold text-slate-600">Benefit description<input value={benefit.description} maxLength={180} onChange={event => updateBenefit(index, 'description', event.target.value)} className={inputClass} /></label><div className="flex items-end gap-4"><label className="min-w-0 flex-1 text-xs font-semibold text-slate-600">Benefit icon<select value={benefit.icon} onChange={event => updateBenefit(index, 'icon', event.target.value)} className={inputClass}>{LUXE_POPUP_ICONS.map(icon => <option key={icon}>{icon}</option>)}</select></label><label className="text-xs font-semibold text-slate-600">Icon colour<input type="color" value={benefit.color} onChange={event => updateBenefit(index, 'color', event.target.value)} className="mt-2 block h-10 w-12" /></label></div>{mediaField(`benefit-${index}`, 'Benefit image', benefit.image, value => updateBenefit(index, 'image', value))}</section>)}</div></details>
      <section className={sectionClass}><h2 className="text-base font-semibold">Popup colours</h2><div className="mt-5 grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3">{LUXE_POPUP_COLOR_FIELDS.map(([key, label]) => <label key={key} className="block text-xs font-semibold text-slate-600">{label}<span className="mt-2 flex items-center gap-3"><input type="color" aria-label={label} value={content.appearance[key]} onChange={event => updateAppearance(key, event.target.value)} className="h-10 w-12 shrink-0 cursor-pointer rounded border border-slate-200 p-1" /><span className="font-mono font-normal uppercase">{content.appearance[key]}</span></span></label>)}</div><button type="button" onClick={() => { setContent(current => ({ ...current, appearance: { ...DEFAULT_LUXE_POPUP.appearance } })); setDirty(true); }} className="mt-5 text-xs font-semibold text-pink-600 underline">Reset popup fonts &amp; colours</button></section>
    </fieldset>
    <section id={previewId} className={sectionClass}><div className="mb-5 flex flex-wrap items-center justify-between gap-4"><h2 className="text-base font-semibold">Live preview</h2><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={memberPreview} onChange={event => setMemberPreview(event.target.checked)} />Preview as a Luxe member</label></div><LuxePopupPreview content={previewContent} membershipPrice={membershipPrice} member={memberPreview} reduceMotion={reduceMotion} /><p className="mt-4 text-xs text-slate-500">Save to publish, then refresh the storefront. The preview does not purchase a membership.</p></section>
  </form>;
}
