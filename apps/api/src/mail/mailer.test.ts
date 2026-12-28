import { describe, expect, it, vi } from 'vitest';
import { resendMailer, sender, type MailMessage } from './mailer';

const message: MailMessage = {
  to: 'ana@example.com',
  fromName: 'Peluquería Lúa',
  replyTo: 'hola@example.com',
  subject: 'Hola',
  text: 'texto',
  html: '<p>texto</p>',
  idempotencyKey: 'k1',
};
const FROM = 'RayRecords <no-reply@example.com>';

describe('sender', () => {
  it('keeps the configured address whatever the name holds', () => {
    expect(sender('Peluquería Lúa', FROM)).toBe('"Peluquería Lúa" <no-reply@example.com>');
    expect(sender('Mala" <otro@example.com>\r\nBcc: x', FROM)).toBe(
      '"Mala otro@example.com Bcc: x" <no-reply@example.com>',
    );
    expect(sender('', FROM)).toBe(FROM);
  });
});

describe('resendMailer', () => {
  it('posts the message with the key and the idempotency key', async () => {
    const request = vi.fn<typeof fetch>(async () => new Response('{}', { status: 200 }));
    await resendMailer({ apiKey: 'secret', from: FROM }, request).send(message);
    const [url, init] = request.mock.calls[0]!;
    expect(url).toBe('https://api.resend.com/emails');
    expect(init?.headers).toMatchObject({
      Authorization: 'Bearer secret',
      'Idempotency-Key': 'k1',
    });
    expect(JSON.parse(String(init?.body))).toMatchObject({
      to: ['ana@example.com'],
      from: '"Peluquería Lúa" <no-reply@example.com>',
      reply_to: 'hola@example.com',
    });
  });

  it('throws on a refusal without the answer in the error', async () => {
    const request = async () => new Response('ana@example.com is wrong', { status: 422 });
    const sending = resendMailer({ apiKey: 'secret', from: FROM }, request).send(message);
    await expect(sending).rejects.toThrow(/^Resend answered 422$/);
  });
});
