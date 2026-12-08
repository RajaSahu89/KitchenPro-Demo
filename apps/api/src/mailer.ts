import nodemailer from 'nodemailer';
import { env } from './config.js';

const configured = Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
const transporter = configured ? nodemailer.createTransport({
  host: env.SMTP_HOST, port: env.SMTP_PORT, secure: env.SMTP_PORT === 465,
  auth: { user: env.SMTP_USER, pass: env.SMTP_PASS }
}) : null;

export async function sendActionEmail(to: string, subject: string, url: string) {
  if (!transporter) {
    if (env.NODE_ENV === 'production') throw new Error('SMTP must be configured in production');
    console.info(`[KitchenPro development email] To: ${to} | ${subject} | ${url}`);
    return;
  }
  await transporter.sendMail({
    from: env.SMTP_FROM, to, subject,
    text: `Use this secure link to continue: ${url}\nIf you did not request this, ignore this email.`,
    html: `<p>Use this secure link to continue:</p><p><a href="${url}">Continue</a></p><p>If you did not request this, ignore this email.</p>`
  });
}
