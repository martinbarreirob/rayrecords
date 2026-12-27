import { z } from 'zod';
import {
  APPOINTMENT_STATUSES,
  APPOINTMENT_STEP_MINUTES,
  MAX_APPOINTMENT_MINUTES,
  MAX_BLOCK_MINUTES,
  SLOT_MINUTES_OPTIONS,
} from '../appointments/constants';
import { BOOKING_SLUG_MAX } from '../appointments/booking-slug';
import {
  EMAIL_MAX_LENGTH,
  EMAIL_RE,
  PHONE_MAX_LENGTH,
  PHONE_MIN_LENGTH,
  PHONE_RE,
} from '../contact-rules';
import { DateOnlySchema, IsoDateTime, ObjectIdString, Text, TimeSchema } from './common';

const Phone = z.string().trim().min(PHONE_MIN_LENGTH).max(PHONE_MAX_LENGTH).regex(PHONE_RE);
const Email = z.string().trim().toLowerCase().max(EMAIL_MAX_LENGTH).regex(EMAIL_RE);
const Minutes = (max: number) =>
  z.number().int().min(APPOINTMENT_STEP_MINUTES).max(max).multipleOf(APPOINTMENT_STEP_MINUTES);
/** A start on the five-minute grid the agenda works with. */
const StepTime = TimeSchema.refine(
  (time) => Number(time.slice(3)) % APPOINTMENT_STEP_MINUTES === 0,
  'La hora debe ser múltiplo de 5 minutos',
);
/** An opening or closing time; `24:00` is not one, so a day closes at 23:55 at the latest. */
export const TimeRangeSchema = z.object({ start: StepTime, end: StepTime });
export type TimeRange = z.infer<typeof TimeRangeSchema>;

const DayRanges = z.array(TimeRangeSchema).max(6);

/** Something the business does: how long it takes and what it costs. */
export const AppointmentServiceSchema = z.object({
  /** Never changes once created: the appointments remember it. */
  id: z.string().regex(/^[a-z0-9-]{1,60}$/),
  name: Text(60),
  minutes: Minutes(MAX_APPOINTMENT_MINUTES),
  /** `null`: the price is not shown. */
  priceCents: z.number().int().min(0).max(1_000_000).nullable(),
  /** «desde 35 €»: the final price depends on the client. */
  fromPrice: z.boolean(),
  /** Offered on the public page; otherwise only the business books it. */
  online: z.boolean(),
});
export type AppointmentService = z.infer<typeof AppointmentServiceSchema>;

/** Days with other hours than usual: holidays (no hours at all) or a special opening. */
export const ScheduleExceptionSchema = z.object({
  from: DateOnlySchema,
  to: DateOnlySchema,
  ranges: DayRanges,
  label: z.string().trim().max(60),
});
export type ScheduleException = z.infer<typeof ScheduleExceptionSchema>;

export const AppointmentRulesSchema = z.object({
  /** How often a start is offered. */
  slotMinutes: z.union(SLOT_MINUTES_OPTIONS.map((n) => z.literal(n))),
  minNoticeMinutes: z.number().int().min(0).max(43_200),
  maxDaysAhead: z.number().int().min(1).max(365),
  cancelNoticeMinutes: z.number().int().min(0).max(43_200),
  /** Appointments to come one phone or email may hold at once. */
  maxActivePerClient: z.number().int().min(1).max(20),
  /** Off: an online booking holds its time but waits for the business to accept it. */
  autoConfirm: z.boolean(),
});

export const AppointmentSettingsSchema = z.object({
  services: z.array(AppointmentServiceSchema).max(60),
  /** Seven days, Monday first; no stretches is a closed day. */
  week: z.array(DayRanges).length(7),
  exceptions: z.array(ScheduleExceptionSchema).max(100),
  rules: AppointmentRulesSchema,
});
export type AppointmentRules = z.infer<typeof AppointmentRulesSchema>;
export type AppointmentSettings = z.infer<typeof AppointmentSettingsSchema>;

/** The public page of the business. It is shared data (not of one user): the address finds it. */
export const BookingPageSchema = z.object({
  /** Empty until the business picks one. */
  slug: z.string().trim().max(BOOKING_SLUG_MAX),
  enabled: z.boolean(),
  name: z.string().trim().max(80),
  intro: z.string().trim().max(500),
  address: z.string().trim().max(200),
  phone: z.union([z.literal(''), Phone]),
  /** Where the business is told about bookings, and where a client's reply goes. */
  email: z.union([z.literal(''), Email]),
});
export type BookingPage = z.infer<typeof BookingPageSchema>;

export const AppointmentStatusSchema = z.enum(APPOINTMENT_STATUSES);
export type AppointmentStatus = z.infer<typeof AppointmentStatusSchema>;

export const AppointmentSchema = z.object({
  id: ObjectIdString,
  /** A `block` is time taken by no client: a walk-in, a break, an errand. */
  kind: z.enum(['appointment', 'block']),
  date: DateOnlySchema,
  time: TimeSchema,
  minutes: z.number().int(),
  /** The service as it was when booked: a later change of name or price does not touch it. */
  serviceId: z.string().optional(),
  serviceName: z.string().optional(),
  priceCents: z.number().int().optional(),
  /** The client, or what a block is for. */
  name: z.string(),
  phone: z.string().optional(),
  email: z.string().optional(),
  notes: z.string().optional(),
  status: AppointmentStatusSchema,
  source: z.enum(['online', 'manual']),
  cancelledBy: z.enum(['client', 'business']).optional(),
  /** The last email to the client did not go out: they have to be told some other way. */
  emailFailed: z.boolean().optional(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type Appointment = z.infer<typeof AppointmentSchema>;

export const AppointmentsQuerySchema = z.object({ from: DateOnlySchema, to: DateOnlySchema });
export type AppointmentsQuery = z.infer<typeof AppointmentsQuerySchema>;

const Notes = z.string().trim().max(500);

export const CreateAppointmentSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('appointment'),
    date: DateOnlySchema,
    time: StepTime,
    serviceId: z.string().max(60),
    /** Missing: the length of the service. */
    minutes: Minutes(MAX_APPOINTMENT_MINUTES).optional(),
    name: Text(80),
    phone: Phone.optional(),
    email: Email.optional(),
    notes: Notes.optional(),
    /** Take the time even if another appointment is there. */
    force: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('block'),
    date: DateOnlySchema,
    time: StepTime,
    minutes: Minutes(MAX_BLOCK_MINUTES),
    name: z.string().trim().max(80).optional(),
    force: z.boolean().optional(),
  }),
]);
export type CreateAppointment = z.infer<typeof CreateAppointmentSchema>;

/** `null` clears an optional field. */
export const UpdateAppointmentSchema = z
  .object({
    date: DateOnlySchema,
    time: StepTime,
    minutes: Minutes(MAX_BLOCK_MINUTES),
    serviceId: z.string().max(60),
    name: Text(80),
    phone: Phone.nullable(),
    email: Email.nullable(),
    notes: Notes.nullable(),
    force: z.boolean(),
  })
  .partial();
export type UpdateAppointment = z.infer<typeof UpdateAppointmentSchema>;

export const AppointmentStatusChangeSchema = z.object({ status: AppointmentStatusSchema });

// --- The public page ---------------------------------------------------------------------------

export const PublicBookingPageSchema = z.object({
  /** The current address: an old one answers too, and the page moves to this. */
  slug: z.string(),
  name: z.string(),
  intro: z.string(),
  address: z.string(),
  phone: z.string(),
  logo: z.string(),
  services: z.array(AppointmentServiceSchema.omit({ online: true })),
  /** The days that may be booked. */
  from: DateOnlySchema,
  to: DateOnlySchema,
  cancelNoticeMinutes: z.number().int(),
  autoConfirm: z.boolean(),
  /** Off while the business has paused online booking: the page only says how to reach it. */
  accepting: z.boolean(),
  /** The public demo: nothing typed there is private and no email goes out. */
  demo: z.boolean(),
});
export type PublicBookingPage = z.infer<typeof PublicBookingPageSchema>;

export const FreeTimesQuerySchema = z.object({
  serviceId: z.string().max(60),
  from: DateOnlySchema,
  to: DateOnlySchema,
});
export type FreeTimesQuery = z.infer<typeof FreeTimesQuerySchema>;

/** Only the days with some free time. */
export const FreeDaySchema = z.object({ date: DateOnlySchema, times: z.array(TimeSchema) });
export type FreeDay = z.infer<typeof FreeDaySchema>;

export const PublicBookingSchema = z.object({
  serviceId: z.string().max(60),
  date: DateOnlySchema,
  time: StepTime,
  name: Text(80),
  phone: Phone,
  email: Email,
  /** A field people never see: only a robot fills it in. */
  website: z.string().max(200).optional(),
});
export type PublicBooking = z.infer<typeof PublicBookingSchema>;

/** An appointment as its client sees it, through the private link. */
export const PublicAppointmentSchema = z.object({
  businessName: z.string(),
  address: z.string(),
  phone: z.string(),
  date: DateOnlySchema,
  time: TimeSchema,
  minutes: z.number().int(),
  serviceName: z.string(),
  priceCents: z.number().int().optional(),
  name: z.string(),
  status: AppointmentStatusSchema,
  /** Until when the client may cancel on their own. */
  cancelUntil: IsoDateTime,
  canCancel: z.boolean(),
});
export type PublicAppointment = z.infer<typeof PublicAppointmentSchema>;

export const PublicBookingResultSchema = z.object({
  /** Opens the appointment again: `/@slug/cita/<token>`. */
  token: z.string(),
  appointment: PublicAppointmentSchema,
});
export type PublicBookingResult = z.infer<typeof PublicBookingResultSchema>;
