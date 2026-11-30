export const isValidUpiId = value => typeof value === 'string' && value.trim().length <= 100 && /^[\w.-]+@[\w.-]+$/.test(value.trim());

export function normalizeSavedPayoutDetails(input) {
  if (input?.type === 'upi') {
    if (!isValidUpiId(input.upiId)) throw new Error('Enter a valid UPI ID, such as yourname@upi.');
    return { type: 'upi', upiId: input.upiId.trim() };
  }
  if (input?.type !== 'bank') throw new Error('Choose a bank account or UPI ID.');
  const fields = ['accountHolderName', 'bankName', 'accountNumber', 'confirmAccountNumber', 'ifsc'];
  if (fields.some(key => typeof input[key] !== 'string' || !input[key].trim())) throw new Error('Complete all bank account fields.');
  const accountNumber = input.accountNumber.trim();
  if (!/^\d{9,18}$/.test(accountNumber)) throw new Error('Enter a valid account number.');
  if (accountNumber !== input.confirmAccountNumber.trim()) throw new Error('Account numbers do not match.');
  const ifsc = input.ifsc.trim().toUpperCase();
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) throw new Error('Enter a valid IFSC code.');
  if (input.accountHolderName.trim().length > 120 || input.bankName.trim().length > 160) throw new Error('Account holder and bank names are too long.');
  return { type: 'bank', accountHolderName: input.accountHolderName.trim(), bankName: input.bankName.trim(), accountNumber, ifsc };
}
