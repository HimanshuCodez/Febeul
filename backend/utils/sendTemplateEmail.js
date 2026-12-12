import { getSavedEmail } from './emailTemplates.js';
import { sendEmail } from './sendEmail.js';
import { notificationsEnabled } from '../notifications/outbox.js';

export const sendTemplateEmail = async (type, to, data) => {
    if (notificationsEnabled() && ['welcome', 'return-request', 'refund-processed', 'order-shipped', 'order-delivered', 'order-cancelled'].includes(type)) return { success: true, queued: true };
    try {
        const { subject, html } = await getSavedEmail(type, { ...data, customerEmail: data?.customerEmail || to });
        return await sendEmail(to, subject, html);
    } catch (error) {
        console.error(`Error sending ${type} email:`, error);
        return { success: false, message: 'Error sending email' };
    }
};
