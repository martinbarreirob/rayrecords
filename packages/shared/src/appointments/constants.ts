import type { AppointmentSettings, AppointmentStatus, TimeRange } from '../schemas/appointments';

/**
 * Constants of the appointments service, with no dependencies: the web reads them, so they live
 * apart from the Zod schemas (the package is `sideEffects: false`).
 */

/** Every start and every length is a multiple of this, so a stay is a whole number of steps. */
export const APPOINTMENT_STEP_MINUTES = 5;
export const MAX_APPOINTMENT_MINUTES = 480;
/** A blocked stretch may take the whole day. */
export const MAX_BLOCK_MINUTES = 1440;

export const MAX_SERVICES = 60;
export const MAX_SERVICE_CENTS = 1_000_000;
/** Days, or stretches of them, with other hours than usual. */
export const MAX_EXCEPTIONS = 400;
/** Opening stretches of one day. */
export const MAX_DAY_RANGES = 6;

export const SLOT_MINUTES_OPTIONS = [5, 10, 15, 20, 30, 60] as const;

/** People who give appointments, at most. */
export const MAX_STAFF = 30;

/**
 * Whose appointments are while the agenda is of one person. The first person of a team takes this
 * id, so the appointments there were are theirs.
 */
export const DEFAULT_STAFF_ID = 'main';

/** What an appointment says instead of its client once their data are erased. */
export const ERASED_CLIENT_NAME = 'Cliente borrado';
/** Months the data of a client are kept after an appointment, at most. */
export const MAX_KEEP_MONTHS = 120;
/** Appointments the record of one client lists, newest first. */
export const MAX_CLIENT_HISTORY = 200;

/** Days one request of the agenda or of the free times may span. */
export const MAX_RANGE_DAYS = 62;

export const APPOINTMENT_STATUSES = [
  'pending',
  'confirmed',
  'done',
  'no_show',
  'cancelled',
] as const;

/** Of an appointment that is still going to happen. */
export const LIVE_APPOINTMENT_STATUSES: readonly AppointmentStatus[] = ['pending', 'confirmed'];

export const APPOINTMENT_STATUS_LABELS: Readonly<Record<AppointmentStatus, string>> = {
  pending: 'Por confirmar',
  confirmed: 'Confirmada',
  done: 'Atendida',
  no_show: 'No vino',
  cancelled: 'Cancelada',
};

/** What a service tints its appointments with in the agenda; the web maps each to its tokens. */
export const APPOINTMENT_COLORS = [
  'blue',
  'violet',
  'teal',
  'green',
  'rose',
  'amber',
  'grey',
] as const;
export type AppointmentColor = (typeof APPOINTMENT_COLORS)[number];

export const APPOINTMENT_COLOR_LABELS: Readonly<Record<AppointmentColor, string>> = {
  blue: 'Azul',
  violet: 'Violeta',
  teal: 'Turquesa',
  green: 'Verde',
  rose: 'Rosa',
  amber: 'Ámbar',
  grey: 'Gris',
};

/** Monday first, like the `week` of the settings. */
export const WEEKDAY_LABELS = [
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
  'Domingo',
] as const;

/** The hours a day starts with when nothing says others. */
export const MORNING: TimeRange = { start: '10:00', end: '14:00' };

const WORKDAY: TimeRange[] = [MORNING, { start: '16:00', end: '20:00' }];

export const DEFAULT_APPOINTMENT_SETTINGS: AppointmentSettings = {
  services: [],
  staff: [],
  week: [WORKDAY, WORKDAY, WORKDAY, WORKDAY, WORKDAY, [MORNING], []],
  exceptions: [],
  rules: {
    slotMinutes: 15,
    minNoticeMinutes: 60,
    maxDaysAhead: 30,
    cancelNoticeMinutes: 180,
    maxActivePerClient: 2,
    autoConfirm: true,
    reminder: true,
    keepMonths: 24,
  },
};

/** A first catalogue for a hair salon, to edit rather than to start from nothing. */
export const SAMPLE_SALON_SERVICES: AppointmentSettings['services'] = [
  {
    id: 'corte-sencillo',
    name: 'Corte sencillo',
    minutes: 20,
    priceCents: 1200,
    fromPrice: false,
    online: true,
    color: 'blue',
  },
  {
    id: 'corte-completo',
    name: 'Corte completo',
    minutes: 30,
    priceCents: 1600,
    fromPrice: false,
    online: true,
    color: 'violet',
  },
  {
    id: 'corte-y-barba',
    name: 'Corte y barba',
    minutes: 45,
    priceCents: 2200,
    fromPrice: false,
    online: true,
    color: 'teal',
  },
  {
    id: 'solo-barba',
    name: 'Solo barba',
    minutes: 20,
    priceCents: 1000,
    fromPrice: false,
    online: true,
    color: 'green',
  },
];
