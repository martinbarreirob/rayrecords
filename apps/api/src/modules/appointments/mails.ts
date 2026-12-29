import { setTimeout } from 'node:timers/promises';
import { MONTH_NAMES, WEEKDAY_LABELS, bookingPath, weekdayIndex } from '@rayrecords/shared';
import type { FastifyBaseLogger } from 'fastify';
import type { Collections } from '../../db/client';
import type { AppointmentDoc, BookingPageDoc } from '../../db/documents';
import type { MailMessage, Mailer } from '../../mail/mailer';

/** What happened to an appointment, as told to its client. */
export type ClientEvent = 'received' | 'confirmed' | 'moved' | 'cancelled' | 'reminder';
/** What the business is told: only what a client did on their own. */
export type BusinessEvent = 'booked' | 'cancelled';

export type MailPage = Pick<BookingPageDoc, 'name' | 'address' | 'phone' | 'email' | 'slugs'> & {
  /** Of the public demo account, that never sends anything. */
  demo: boolean;
};

/** «martes 12 de enero». */
export function dayText(date: string): string {
  const [, month, day] = date.split('-').map(Number) as [number, number, number];
  return `${WEEKDAY_LABELS[weekdayIndex(date)]!.toLowerCase()} ${day} de ${MONTH_NAMES[month - 1]}`;
}

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );

interface Content {
  title: string;
  intro: string;
  rows: [string, string][];
  link?: { label: string; url: string };
  foot?: string;
}

function render(content: Content): { text: string; html: string } {
  const rows = content.rows.filter(([, value]) => value);
  const text = [
    content.title,
    content.intro,
    rows.map(([label, value]) => `${label}: ${value}`).join('\n'),
    content.link && `${content.link.label}: ${content.link.url}`,
    content.foot,
  ]
    .filter(Boolean)
    .join('\n\n');
  const e = escapeHtml;
  const html = `<!doctype html><html lang="es"><body style="margin:0;padding:24px;background:#fafafa;color:#2f2f2f;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;font-size:15px;line-height:1.5">
<div style="max-width:480px;margin:0 auto;padding:24px;background:#fff;border:1px solid #e2e2e2;border-radius:14px">
<h1 style="margin:0 0 12px;font-size:20px">${e(content.title)}</h1>
<p style="margin:0 0 16px">${e(content.intro)}</p>
<table style="border-collapse:collapse">${rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:4px 16px 4px 0;color:#737373;vertical-align:top">${e(label)}</td><td style="padding:4px 0;font-weight:600">${e(value)}</td></tr>`,
    )
    .join('')}</table>
${content.link ? `<p style="margin:20px 0 0"><a href="${e(content.link.url)}" style="display:inline-block;padding:10px 18px;border-radius:6px;background:#2b2b2b;color:#fff;text-decoration:none">${e(content.link.label)}</a></p>` : ''}
${content.foot ? `<p style="margin:20px 0 0;color:#737373;font-size:13px">${e(content.foot)}</p>` : ''}
</div></body></html>`;
  return { text, html };
}

const CLIENT_TEXTS: Record<ClientEvent, { subject: string; intro: string }> = {
  received: {
    subject: 'Hemos recibido tu solicitud',
    intro: 'Te guardamos la hora. Te avisaremos por email cuando la confirmemos.',
  },
  confirmed: { subject: 'Tu cita está confirmada', intro: 'Te esperamos.' },
  moved: { subject: 'Tu cita ha cambiado', intro: 'Estos son los datos nuevos de tu cita.' },
  cancelled: { subject: 'Tu cita se ha cancelado', intro: 'Esta cita ya no está en la agenda.' },
  reminder: {
    subject: 'Recordatorio de tu cita de mañana',
    intro: 'Si no puedes venir, cancélala cuanto antes para que otra persona aproveche la hora.',
  },
};

export function clientMessage(
  event: ClientEvent,
  doc: AppointmentDoc,
  page: MailPage,
  publicUrl: string,
): Omit<MailMessage, 'to' | 'idempotencyKey'> {
  const { subject, intro } = CLIENT_TEXTS[event];
  const slug = page.slugs?.[0];
  return {
    fromName: page.name || 'RayRecords',
    ...(page.email && { replyTo: page.email }),
    subject: `${subject}: ${dayText(doc.date)}, ${doc.time}`,
    ...render({
      title: subject,
      intro: `Hola, ${doc.name}. ${intro}`,
      rows: [
        ['Día', dayText(doc.date)],
        ['Hora', doc.time],
        ['Servicio', doc.serviceName ?? ''],
        ['Con', doc.staffName ?? ''],
        ['Dónde', [page.name, page.address].filter(Boolean).join(', ')],
        ['Teléfono', page.phone],
      ],
      ...(event !== 'cancelled' &&
        slug &&
        doc.token && {
          link: {
            label: 'Ver o cancelar la cita',
            url: publicUrl + bookingPath(slug, 'cita', doc.token),
          },
        }),
      foot: [
        'Recibes este mensaje porque se ha pedido una cita con esta dirección.',
        slug && `Qué se hace con tus datos: ${publicUrl}${bookingPath(slug, 'privacidad')}`,
      ]
        .filter(Boolean)
        .join(' '),
    }),
  };
}

export function businessMessage(
  event: BusinessEvent,
  doc: AppointmentDoc,
  publicUrl: string,
): Omit<MailMessage, 'to' | 'idempotencyKey'> {
  const title =
    event === 'cancelled'
      ? 'Un cliente ha cancelado su cita'
      : doc.status === 'pending'
        ? 'Cita nueva por confirmar'
        : 'Cita nueva';
  return {
    fromName: 'RayRecords',
    ...(doc.email && { replyTo: doc.email }),
    subject: `${title}: ${dayText(doc.date)}, ${doc.time}`,
    ...render({
      title,
      intro: event === 'cancelled' ? 'La hora vuelve a estar libre.' : 'Reservada desde tu página.',
      rows: [
        ['Cliente', doc.name],
        ['Teléfono', doc.phone ?? ''],
        ['Día', dayText(doc.date)],
        ['Hora', doc.time],
        ['Servicio', doc.serviceName ?? ''],
        ['Con', doc.staffName ?? ''],
      ],
      link: { label: 'Abrir la agenda', url: `${publicUrl}/citas/agenda?dia=${doc.date}` },
    }),
  };
}

/** Before trying a second time. */
const RETRY_MS = 1000;

/**
 * The emails of the appointments. They go out behind the answer, so a slow provider never keeps a
 * client waiting, and one after another, since closing a few days may cancel dozens at once and the
 * provider takes only so many a second. One the client should have got and did not is marked on the
 * appointment.
 */
export class AppointmentMails {
  /** Ends when everything asked for so far has gone out. */
  private queue = Promise.resolve();

  constructor(
    private readonly mailer: Mailer,
    private readonly publicUrl: string,
    private readonly log: Pick<FastifyBaseLogger, 'error'>,
  ) {}

  toClient(event: ClientEvent, doc: AppointmentDoc, page: MailPage, c: Collections): void {
    if (!doc.email || page.demo) return;
    const message = clientMessage(event, doc, page, this.publicUrl);
    this.run(async () => {
      const sent = await this.deliver({
        ...message,
        to: doc.email!,
        idempotencyKey: `${doc._id.toHexString()}-client-${event}-${doc.updatedAt.getTime()}`,
      });
      await c.appointments.updateOne(
        { _id: doc._id },
        sent ? { $unset: { emailFailed: '' } } : { $set: { emailFailed: true } },
      );
    });
  }

  toBusiness(event: BusinessEvent, doc: AppointmentDoc, page: MailPage): void {
    if (!page.email || page.demo) return;
    const message = businessMessage(event, doc, this.publicUrl);
    this.run(async () => {
      await this.deliver({
        ...message,
        to: page.email,
        idempotencyKey: `${doc._id.toHexString()}-business-${event}-${doc.updatedAt.getTime()}`,
      });
    });
  }

  /** Once nothing is on its way (the shutdown, the tests). */
  async idle(): Promise<void> {
    let last;
    do {
      last = this.queue;
      await last;
    } while (last !== this.queue);
  }

  /** Two tries; whether it went out. */
  private async deliver(message: MailMessage): Promise<boolean> {
    for (let attempt = 1; ; attempt++) {
      try {
        await this.mailer.send(message);
        return true;
      } catch (error) {
        if (attempt < 2) {
          await setTimeout(RETRY_MS);
          continue;
        }
        this.log.error({ err: error }, 'An appointment email could not be sent');
        return false;
      }
    }
  }

  private run(task: () => Promise<void>): void {
    this.queue = this.queue
      .then(task)
      .catch((error: unknown) => this.log.error({ err: error }, 'Appointment email failed'));
  }
}
