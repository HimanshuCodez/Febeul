/* eslint-disable react/prop-types */
import { useState } from 'react';
import axios from 'axios';
import { toast } from 'react-toastify';
import { FiUpload } from 'react-icons/fi';
import { CMS_BANNER_TYPES, CMS_BANNER_UPLOAD_HINT, validateCmsUpload } from '../../../shared/cmsUploads.js';
import { policyImageSource } from '../../../shared/policyImages.js';

const fieldClass = 'mt-1 w-full min-w-0 rounded-xl border border-gray-300 bg-gray-50 p-3 text-sm text-gray-700 outline-none focus:border-pink-300';
export default function PolicyImageEditor({ item, onChange, onUploadState, backendUrl, token }) {
  const [uploading, setUploading] = useState(false);
  const upload = async event => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const error = CMS_BANNER_TYPES.includes(file.type) ? validateCmsUpload(file) : 'Choose a JPG, PNG, WebP or GIF image.';
    if (error) { toast.error(error); return; }
    const body = new FormData(); body.append('image', file);
    setUploading(true); onUploadState(1);
    try {
      const { data } = await axios.post(`${backendUrl}/api/policy/upload`, body, { headers: { token }, timeout: 130000 });
      if (!data.success || !policyImageSource(data.imageUrl)) throw new Error(data.message || 'Image upload failed.');
      onChange({ src: data.imageUrl });
      toast.success('Image uploaded. Save All Changes to publish it.');
    } catch (error) {
      toast.error(error.response?.data?.message || error.message || 'Image upload failed.');
    } finally { setUploading(false); onUploadState(-1); }
  };
  return (
    <div className="min-w-0 flex-1 space-y-3">
      <label className="block text-xs font-semibold text-gray-700">Image URL
        <input type="text" inputMode="url" value={item.src || ''} onChange={event => onChange({ src: event.target.value })} disabled={uploading} placeholder="https://…" className={fieldClass} />
      </label>
      <label className={`inline-flex items-center gap-2 rounded-lg border border-pink-200 bg-pink-50 px-3 py-2 text-xs font-bold text-pink-600 focus-within:ring-2 focus-within:ring-pink-300 ${uploading ? 'opacity-60' : 'cursor-pointer hover:bg-pink-100'}`}>
        <FiUpload /> {uploading ? 'Uploading image…' : 'Upload image'}
        <input type="file" accept={CMS_BANNER_TYPES.join(',')} aria-label="Upload policy image" onChange={upload} disabled={uploading} className="sr-only" />
      </label>
      <p className="text-xs text-gray-500">{CMS_BANNER_UPLOAD_HINT}</p>
      {uploading && <p role="status" className="text-sm text-pink-600">Uploading image…</p>}
      {policyImageSource(item.src) && <img src={policyImageSource(item.src)} alt={item.alt || 'Policy image preview'} className="max-h-56 max-w-full rounded-xl border border-gray-200 object-contain" />}
      <label className="block text-xs font-semibold text-gray-700">Image description (alt text)
        <input type="text" value={item.alt || ''} onChange={event => onChange({ alt: event.target.value })} placeholder="Describe the image for accessibility" className={fieldClass} />
      </label>
      <label className="block text-xs font-semibold text-gray-700">Caption (optional)
        <input type="text" value={item.caption || ''} onChange={event => onChange({ caption: event.target.value })} className={fieldClass} />
      </label>
    </div>
  );
}
