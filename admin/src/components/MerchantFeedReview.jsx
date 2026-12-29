/* eslint-disable react/prop-types */
export default function MerchantFeedReview({ value = 'pending', onChange }) {
  return <div className="mt-4 rounded-xl border border-gray-200 bg-white p-3 text-gray-800">
    <label className="block text-sm font-medium">Merchant feed review<select aria-label="Merchant feed review" className="mt-2 w-full rounded-lg border border-gray-300 bg-white p-2 text-sm" value={value} onChange={event => onChange(event.target.value)}><option value="pending">Pending owner review</option><option value="approved">Reviewed apparel: include in feed</option><option value="excluded">Exclude from merchant feed</option></select></label>
    <p className="mt-2 text-xs leading-relaxed text-gray-500">Review the product, images and destination against the merchant policies for India before including it. Adult-oriented content must be excluded. This setting prepares the public feed; platform submission and approval are separate.</p>
  </div>;
}
