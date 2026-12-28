# Appointments module

The area «Citas» (`/citas`) and the public booking pages (`/:slug`, just the name of the business), for users with the `appointments` service. The first version is made for hair salons with one professional; the data already name the professional (`staffId`), so more can come later without a migration.

## What is built

| Screen         | Route                | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agenda         | `/citas/agenda`      | A day or a week on a grid of hours, closed time shaded, each appointment with the colour of its service. The hours are here too: see below. A press on a free spot writes an appointment there; «Nueva cita» offers the next free times. «Ocupar ahora» blocks the next 15 to 60 minutes for a walk-in. The whole dialog moves, confirms, cancels and recovers an appointment and marks «Atendida» or «No vino». An appointment whose last email failed carries a mark. Read again every minute. `?dia=YYYY-MM-DD` opens a day, `?nueva=1` a new appointment (palette) |
| Clientes       | `/citas/clientes`    | Whoever has booked, put together from the appointments (`clientKey`: the phone or, without one, the email); one with only a name cannot be told apart and is not listed. Visits, misses, last and next appointment, what they spent. A press opens the record: contact, history, a note and «Borrar sus datos»                                                                                                                                                                                                                                                         |
| Servicios      | `/citas/servicios`   | A card per service: length, price (or none), «desde», colour and whether it is booked online. A press opens it to be changed right there, and each saves on its own; a new one is written in a modal with the same form. The order, dragged by the grip or with the arrows on it, is the one of the public page. An empty list offers a set of examples                                                                                                                                                                                                                |
| Página pública | `/citas/pagina`      | Address, name, text, contact, the email that gets the notices, the rules of online booking, the switch that pauses it, a preview as it is written, a QR and the link                                                                                                                                                                                                                                                                                                                                                                                                   |
| Exportación    | `/citas/exportacion` | The common export screen with the blocks of the appointments: see [EXPORTS.md](EXPORTS.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Booking page   | `/:slug`             | Public. Service (with its first free time), then day and time, then name, phone and email                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Appointment    | `/:slug/cita/:token` | Public, by the private link of the email: the data, the calendar file and cancelling until the deadline                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Privacy notice | `/:slug/privacidad`  | Public. Who keeps the data, what for, until when and the rights of the client, written with the data of the business                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

### The hours, inside the agenda

- **Each day carries its hours.** The head of a day says when it opens; pressed, it changes that day or, with «Todos los jueves», the usual week. It saves on its own.
- **Closing.** One day from its head, or several on a calendar (62 at most) with a reason. When there are appointments still to come it asks, every time: cancel them, telling whoever left an email, or keep them. The days are closed first, so nobody books meanwhile.
- **The usual week** («Horario habitual») goes by groups of days with the same hours, and lists the days that differ. It opens by itself the first time (`scheduled` is false until a week is saved), filled in with the most common one. Until then the public page takes no bookings: the hours are only a suggestion.
- **Two devices.** The settings carry a `version`. Every change is a function over the settings (`AppointmentSettingsStore.save`): when the API has newer ones it is worked out again from them, so nobody undoes what another device did.
- **On a phone** the agenda is a list: who is here now, the appointments and the free stretches between them, each with its button. The strip of the week says how full each day is.

## Rules

- Free times are worked out by `freeTimes` (`packages/shared/src/appointments/availability.ts`, no Zod): the opening hours of the day (an exception replaces the week), cut into steps of `slotMinutes`, minus what is taken, inside the notice and the days ahead.
- **Two people never get the same time.** Every appointment that takes time stores `holds`, one key per five minutes (`staff|date|minute`), under a unique index: of two simultaneous bookings MongoDB accepts one and the other answers 409 `time_taken`. A cancelled appointment loses its `holds`. The business may go over another appointment with `force`; that one keeps only the steps nobody else holds.
- Changing the hours or the services never touches the appointments already given: each keeps its length, service name and price.
- **The address is just a name**, so it shares the root with the screens of the app: `isReservedSlug` (`packages/shared/src/appointments/booking-slug.ts`) lists what no business can take. A new screen at the root goes in that list; a test of the web fails if it does not.
- An earlier address keeps leading to the page, so printed cards and old emails work, and no other business can take it. The address cannot be the username: five wrong passwords lock an account, and the page would publish which one to try.
- What a stranger sees of the agenda is only which times are free.

## Emails

Sent after the answer, so a slow provider never delays a booking, with a second try; if both fail the appointment gets `emailFailed` and the booking stands. The client hears of the booking, its confirmation, a change of day or time and a cancellation; the business of each online booking and cancellation, at the address of its page. Replies go to the business.

**The reminder.** The day before, between 10:00 and 21:00, each confirmed appointment with an email gets one, unless it was booked that same day or the business turned it off (`rules.reminder`). The appointment is marked first (`remindedFor`, with its day), so it goes out once, and again if it is moved. `startDuties` (`apps/api/src/modules/appointments/duties.ts`) looks every quarter of an hour, inside the API process: with two copies of the API the mark still lets only one send it.

`MAIL_DRIVER=log` (the default) sends nothing and logs that it would have. `resend` needs `RESEND_API_KEY`, `MAIL_FROM` and `PUBLIC_URL`; the API does not start with only some of them. See [deploy/README.md](../deploy/README.md).

## The data of the clients

- **They expire.** `rules.keepMonths` after an appointment (two years by default, chosen in «Página pública»), the duties take the name, contact, notes and private link out of it. It stays with its service and price, so the figures do not change. The note about a client goes with their last appointment.
- **They can be erased before**, from their record, once they have no appointment to come.
- **The privacy notice** (`/:slug/privacidad`) is linked from the booking form and every email. It is written with the owner's name and tax id (`legalName`, `taxId`), the address and phone of the page and `keepMonths`. It needs a legal review before a real business uses it.
- A client is named by the id of one of their appointments, never by phone or email in an address, where the logs would keep it.

## Charging in the till

For a business that also has `management`. Each service may say what it is in the stock (`productId`, «En la caja es»: only products that do not work with stock). «Cobrar» in the appointment opens the till (`/gestion/ventas?cita=<id>`) with that product, at the price of the appointment when the product has an open price; a sale already there is parked. The ticket goes with `appointmentId`: the API notes `ticketId` on the appointment and marks it as attended. One that is charged cannot be charged again (409 `charged`) unless its ticket is voided; reopening the ticket notes it again. VAT, numbering and cash closes are those of any ticket.

## Abuse

Per address: 120 reads a minute and 10 writes every 15 minutes. Per client (phone or email): `maxActivePerClient` future appointments. A hidden field catches simple robots. There is no captcha; Turnstile is the next step if real abuse shows up.

The demo account has a public password, so its page cannot be changed and it never sends an email. The page says it is a demo.

## Not built

- Before a real business uses it: a lawyer's review of the privacy notice and a processing agreement between the business and RayRecords.
- Several professionals and logins for the staff.
- WhatsApp or SMS (they need a provider and cost money per message), deposits, a waiting list.
- The directory of professionals inside RayRecords.
