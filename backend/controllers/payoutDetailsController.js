import userModel from '../models/userModel.js';
import { normalizeSavedPayoutDetails } from '../../shared/refundPayoutDetails.js';

const savedDetails = user => ({
  bankAccount: user.bankAccount?.accountNumber ? user.bankAccount : null,
  upiDetails: user.upiDetails?.upiId ? user.upiDetails : null,
});

export async function savePayoutDetails(req, res) {
  let details;
  try { details = normalizeSavedPayoutDetails(req.body); }
  catch (error) { return res.status(400).json({ success: false, message: error.message }); }
  try {
    const { type, ...values } = details;
    const field = type === 'bank' ? 'bankAccount' : 'upiDetails';
    const user = await userModel.findByIdAndUpdate(req.userId, { $set: { [field]: { ...values, addedAt: new Date() } } }, { new: true, runValidators: true }).select('+upiDetails');
    if (!user) return res.status(404).json({ success: false, message: 'Account not found.' });
    return res.json({ success: true, message: type === 'bank' ? 'Bank account saved to your profile.' : 'UPI ID saved to your profile.', payoutDetails: savedDetails(user) });
  } catch { return res.status(500).json({ success: false, message: 'Could not save your refund details. Please try again.' }); }
}

export async function removePayoutDetails(req, res) {
  const type = req.body?.type;
  if (!['bank', 'upi'].includes(type)) return res.status(400).json({ success: false, message: 'Choose the saved refund method to remove.' });
  try {
    const field = type === 'bank' ? 'bankAccount' : 'upiDetails';
    const user = await userModel.findByIdAndUpdate(req.userId, { $unset: { [field]: '' } }, { new: true }).select('+upiDetails');
    if (!user) return res.status(404).json({ success: false, message: 'Account not found.' });
    return res.json({ success: true, message: 'Saved refund details removed.', payoutDetails: savedDetails(user) });
  } catch { return res.status(500).json({ success: false, message: 'Could not remove your refund details. Please try again.' }); }
}
