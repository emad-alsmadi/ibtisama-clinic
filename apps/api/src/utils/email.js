import nodemailer from 'nodemailer';
import { config } from '../config/env.js';

// Created on first use, after the configuration is loaded (BUG-08: the transport used to be
// built at import time, before dotenv ran, so SMTP settings in .env were ignored).
let transporter;
let transporterKey;

function getTransport(smtp) {
  const key = JSON.stringify(smtp);
  if (!transporter || key !== transporterKey) {
    transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.port === 465,
      auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
    });
    transporterKey = key;
  }
  return transporter;
}

/** Sends through SMTP when SMTP_HOST is set; otherwise logs that nothing was sent (never the content). */
async function deliver({ to, subject, html }) {
  const { smtp } = config();
  if (!smtp) {
    console.log(`📧 SMTP غير مُعدّ؛ لم تُرسل رسالة "${subject}"`);
    return;
  }
  await getTransport(smtp).sendMail({ from: smtp.from, to, subject, html });
}

export async function sendAppointmentConfirmation(data) {
  const subject =
    data.status === 'confirmed'
      ? '✓ تأكيد موعدك — عيادة ابتسامة'
      : '⏳ طلب حجز موعد — عيادة ابتسامة';

  const html = `
    <div dir="rtl" style="font-family: 'Segoe UI', Tahoma, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; background: #E8F4FC;">
      <div style="background: white; border-radius: 16px; padding: 32px; border: 1px solid #C5E4F3;">
        <h1 style="color: #0F2942; margin-bottom: 8px;">عيادة ابتسامة</h1>
        <p style="color: #0284C7; font-size: 14px;">Ibtisama Dental Clinic</p>
        <hr style="border: none; border-top: 1px solid #C5E4F3; margin: 24px 0;" />
        <p>مرحباً <strong>${data.patientName}</strong>،</p>
        <p>${data.status === 'confirmed' ? 'تم تأكيد موعدك بنجاح.' : 'تم استلام طلب حجز موعدك وهو قيد المراجعة.'}</p>
        <table style="width: 100%; margin: 24px 0; border-collapse: collapse;">
          <tr><td style="padding: 8px 0; color: #64748B;">الخدمة</td><td style="padding: 8px 0; font-weight: bold;">${data.serviceName}</td></tr>
          <tr><td style="padding: 8px 0; color: #64748B;">الطبيب</td><td style="padding: 8px 0; font-weight: bold;">${data.dentistName}</td></tr>
          <tr><td style="padding: 8px 0; color: #64748B;">التاريخ</td><td style="padding: 8px 0; font-weight: bold;">${data.date}</td></tr>
          <tr><td style="padding: 8px 0; color: #64748B;">الوقت</td><td style="padding: 8px 0; font-weight: bold;">${data.startTime} — ${data.endTime}</td></tr>
        </table>
        <p style="color: #64748B; font-size: 13px;">للاستفسار: info@ibtisama-clinic.com | 920012345</p>
      </div>
    </div>
  `;

  await deliver({ to: data.email, subject, html });
}

export async function sendPasswordResetEmail(email, resetUrl) {
  const html = `
    <div dir="rtl" style="font-family: 'Segoe UI', Tahoma, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px;">
      <h2 style="color: #0F2942;">إعادة تعيين كلمة المرور</h2>
      <p>اضغط على الرابط التالي لإعادة تعيين كلمة مرورك:</p>
      <a href="${resetUrl}" style="color: #0D9488; font-weight: bold;">إعادة تعيين كلمة المرور</a>
      <p style="color: #64748B; font-size: 13px;">صالح لمدة 30 دقيقة، ولمرة واحدة فقط. إن لم تطلب إعادة التعيين فتجاهل هذه الرسالة.</p>
    </div>
  `;

  // The URL contains the reset token: it goes into the email only, never into a log (SEC-04).
  await deliver({ to: email, subject: 'إعادة تعيين كلمة المرور — عيادة ابتسامة', html });
}
