import { env } from './env.js';
import { log } from './log.js';

export async function sendEmail({ to, subject, text }) {
  if (!env.BREVO_API_KEY) {
    // Development only: production refuses to start without a key.
    console.log(`\n--- Email to ${to} (not sent) ---\n${subject}\n\n${text}\n---\n`);
    return;
  }
  // Brevo's web API, because free hosts block the SMTP ports.
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sender: { email: env.EMAIL_FROM, name: 'AI Interview' },
      to: [{ email: to }],
      subject,
      textContent: text,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    // Brevo's error code only: its message can repeat the student's address.
    const { code } = await res.json().catch(() => ({}));
    throw new Error(`Brevo replied ${res.status} ${code ?? ''}`);
  }
  log('info', 'email_sent');
}
