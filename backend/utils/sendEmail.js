import { Resend } from 'resend';

const sendEmail = async (to, subject, htmlContent) => {
    if (!process.env.RESEND_API_KEY) return { success: false, message: 'Email delivery is not configured.' };
    try {
        const resend = new Resend(process.env.RESEND_API_KEY);
        const { data, error } = await resend.emails.send({
            from: 'noreply@febeul.com', // Using a consistent 'from' address
            to: to,
            subject: subject,
            html: htmlContent,
        });

        if (error) {
            console.error('Error sending email to', to, ':', error);
            return { success: false, message: 'Error sending email' };
        }

        console.log('Email sent successfully to', to, ':', data);
        return { success: true, message: 'Email sent successfully' };
    } catch (error) {
        console.error('Caught an exception sending email to', to, ':', error);
        return { success: false, message: 'Error sending email' };
    }
};

export { sendEmail };
