# Appointments module

The area «Citas» (`/citas`) and the public booking pages (`/@slug`), for users with the `appointments` service. The first version is made for hair salons with one professional; the data already name the professional (`staffId`), so more can come later without a migration.

## What is built

| Screen         | Route                | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agenda         | `/citas/agenda`      | A day or a week (a phone shows one day) on a grid of hours, closed time shaded. A press on a free spot starts an appointment there; «Ocupar ahora» blocks the next 15 to 60 minutes for a walk-in. The dialog creates, moves, confirms, cancels and recovers an appointment and marks «Atendida» or «No vino». An appointment whose last email failed carries a mark. Read again every minute and when the window takes the focus. `?dia=YYYY-MM-DD` opens a day, `?nueva=1` a new appointment (palette) |
| Servicios      | `/citas/servicios`   | Name, length, price (or none), «desde» and whether it is booked online. An empty list offers a set of examples                                                                                                                                                                                                                                                                                                                                                                                           |
| Horario        | `/citas/horario`     | The usual week in stretches, the days that differ (holidays, special hours) and the rules of online booking                                                                                                                                                                                                                                                                                                                                                                                              |
| Página pública | `/citas/pagina`      | Address, name, text, contact, the email that gets the notices, a QR and the switch that pauses bookings                                                                                                                                                                                                                                                                                                                                                                                                  |
| Booking page   | `/@slug`             | Public. Service, then day and time, then name, phone and email                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Appointment    | `/@slug/cita/:token` | Public, by the private link of the email: the data, the calendar file and cancelling until the deadline                                                                                                                                                                                                                                                                                                                                                                                                  |

## Rules

- Free times are worked out by `freeTimes` (`packages/shared/src/appointments/availability.ts`, no Zod): the opening hours of the day (an exception replaces the week), cut into steps of `slotMinutes`, minus what is taken, inside the notice and the days ahead.
- **Two people never get the same time.** Every appointment that takes time stores `holds`, one key per five minutes (`staff|date|minute`), under a unique index: of two simultaneous bookings MongoDB accepts one and the other answers 409 `time_taken`. A cancelled appointment loses its `holds`. The business may go over another appointment with `force`; that one keeps only the steps nobody else holds.
- Changing the hours or the services never touches the appointments already given: each keeps its length, service name and price.
- An earlier address keeps leading to the page, so printed cards and old emails work, and no other business can take it. The address cannot be the username: five wrong passwords lock an account, and the page would publish which one to try.
- What a stranger sees of the agenda is only which times are free.

## Emails

Sent after the answer, so a slow provider never delays a booking, with a second try; if both fail the appointment gets `emailFailed` and the booking stands. The client hears of the booking, its confirmation, a change of day or time and a cancellation; the business of each online booking and cancellation, at the address of its page. Replies go to the business.

`MAIL_DRIVER=log` (the default) sends nothing and logs that it would have. `resend` needs `RESEND_API_KEY`, `MAIL_FROM` and `PUBLIC_URL`; the API does not start with only some of them. See [deploy/README.md](../deploy/README.md).

## Abuse

Per address: 120 reads a minute and 10 writes every 15 minutes. Per client (phone or email): `maxActivePerClient` future appointments. A hidden field catches simple robots. There is no captcha; Turnstile is the next step if real abuse shows up.

The demo account has a public password, so its page cannot be changed and it never sends an email. The page says it is a demo.

## Not built

- Before a real business uses it: a privacy notice with the legal data of the business (the form only says what the data are for), a processing agreement and deleting old client data on its own.
- Several professionals, logins for the staff, WhatsApp or SMS, reminders the day before, deposits, a waiting list, charging an appointment in the till, a client record, exports.
- The directory of professionals inside RayRecords.
