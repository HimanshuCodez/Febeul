import { useState } from 'react';
import { Edit, Loader, Save, Smartphone } from 'lucide-react';
import { toast } from 'react-hot-toast';
import useAuthStore from '../store/authStore';
import { isValidUpiId } from '../../../shared/refundPayoutDetails.js';

export default function SavedUpiDetails() {
  const saved = useAuthStore(state => state.user?.upiDetails?.upiId || '');
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  const save = async event => {
    event.preventDefault(); setError('');
    if (!isValidUpiId(value)) return setError('Enter a valid UPI ID, such as yourname@upi.');
    setBusy(true);
    try {
      await useAuthStore.getState().savePayoutDetails({ type: 'upi', upiId: value });
      setEditing(false); toast.success('UPI ID saved for future refunds.');
    } catch (issue) { setError(issue.response?.data?.message || issue.message); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    setBusy(true); setError('');
    try {
      await useAuthStore.getState().removePayoutDetails('upi');
      setConfirmRemove(false); setValue(''); toast.success('Saved UPI ID removed.');
    } catch (issue) { setError(issue.response?.data?.message || issue.message); }
    finally { setBusy(false); }
  };
  return <section aria-label="Saved UPI details" className="mt-6 border-t border-slate-200 pt-6">
    <h3 className="mb-2 flex items-center gap-2 font-sans text-base font-semibold text-slate-800"><Smartphone size={18} className="text-pink-500" />UPI for refunds</h3>
    <p className="mb-4 text-xs leading-relaxed text-slate-500">Save a UPI ID to use when requesting a cash-on-delivery refund.</p>
    {saved && !editing ? <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      <p className="break-all text-sm font-semibold text-slate-800">{saved}</p>
      <div className="mt-3 flex flex-wrap gap-3">
        <button type="button" disabled={busy} onClick={() => { setValue(saved); setEditing(true); setError(''); setConfirmRemove(false); }} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-pink-600 hover:bg-pink-50"><Edit size={14} />Edit UPI ID</button>
        <button type="button" disabled={busy} onClick={() => setConfirmRemove(true)} className="min-h-10 rounded-lg px-3 text-xs font-semibold text-rose-600 hover:bg-rose-50">Remove UPI ID</button>
      </div>
      {confirmRemove && <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3"><p className="text-xs text-rose-700">Remove this saved UPI ID?</p><div className="mt-3 flex flex-wrap gap-3"><button type="button" disabled={busy} onClick={remove} className="min-h-10 rounded-lg bg-rose-600 px-4 text-xs font-semibold text-white">Confirm removal</button><button type="button" disabled={busy} onClick={() => setConfirmRemove(false)} className="min-h-10 px-3 text-xs">Keep UPI ID</button></div></div>}
    </div> : <form onSubmit={save} className="space-y-3">
      <label htmlFor="profile-refund-upi" className="block text-sm font-medium text-slate-700">UPI ID</label>
      <input id="profile-refund-upi" value={value} maxLength={100} disabled={busy} aria-invalid={Boolean(error)} aria-describedby={error ? 'profile-upi-error' : undefined} onChange={event => { setValue(event.target.value); setError(''); }} placeholder="yourname@upi" autoCapitalize="none" spellCheck={false} className="min-h-11 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-pink-400 focus:ring-2 focus:ring-pink-100" />
      <div className="flex flex-wrap gap-3"><button type="submit" disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-pink-500 px-4 text-xs font-semibold text-white disabled:opacity-50">{busy ? <Loader size={15} className="animate-spin" /> : <Save size={15} />}Save UPI ID</button>{saved && <button type="button" disabled={busy} onClick={() => { setEditing(false); setError(''); }} className="min-h-11 rounded-xl border border-slate-200 px-4 text-xs">Cancel UPI edit</button>}</div>
    </form>}
    {error && <p id="profile-upi-error" role="alert" className="mt-3 text-xs text-red-600">{error}</p>}
  </section>;
}
