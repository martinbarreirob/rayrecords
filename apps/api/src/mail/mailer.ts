import type { Config } from '../config';

export interface MailMessage {
  to: string;
  /** Shown as the sender's name; the address is always the configured one. */
  fromName: string;
  replyTo?: string;
  subject: string;
  text: string;
  html: string;
  /** The same key never sends twice, so a retry after a lost answer is safe. */
  idempotencyKey: string;
}

export interface Mailer {
  /** Throws when the message could not be handed over. */
  send(message: MailMessage): Promise<void>;
}

export const silentMailer: Mailer = { send: async () => undefined };

const SEND_TIMEOUT_MS = 10_000;

/** A sender `"Name" <address>` out of a name typed by a user: nothing in it can break the header. */
export function sender(name: string, from: string): string {
  const address = /<([^<>]+)>/.exec(from)?.[1] ?? from.trim();
  const clean = name
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f"\\<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean ? `"${clean}" <${address}>` : from;
}

/** Sends through the HTTP API of Resend. */
export function resendMailer(
  options: { apiKey: string; from: string },
  request: typeof fetch = fetch,
): Mailer {
  return {
    async send(message) {
      const response = await request('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': message.idempotencyKey,
        },
        body: JSON.stringify({
          from: sender(message.fromName, options.from),
          to: [message.to],
          subject: message.subject,
          text: message.text,
          html: message.html,
          ...(message.replyTo && { reply_to: message.replyTo }),
        }),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      // Only the status: the body may repeat the client's address, which has no place in a log.
      if (!response.ok) throw new Error(`Resend answered ${response.status}`);
      await response.body?.cancel();
    },
  };
}

/** `log`: nothing leaves. In development the text is printed, so its links can be followed. */
export function createMailer(config: Pick<Config, 'mail' | 'nodeEnv'>): Mailer {
  if (config.mail.driver === 'resend') return resendMailer(config.mail);
  if (config.nodeEnv !== 'development') return silentMailer;
  return {
    async send(message) {
      console.log(`[mail not sent] to ${message.to}: ${message.subject}\n${message.text}\n`);
    },
  };
}
