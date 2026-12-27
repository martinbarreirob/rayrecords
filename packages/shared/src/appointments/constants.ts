import type { AppointmentSettings, AppointmentStatus } from '../schemas/appointments';

/**
 * Constants of the appointments service, with no dependencies: the web reads them, so they live
 * apart from the Zod schemas (the package is `sideEffects: false`).
 */

/** Every start and every length is a multiple of this, so a stay is a whole number of steps. */
export const APPOINTMENT_STEP_MINUTES = 5;
export const MAX_APPOINTMENT_MINUTES = 480;
/** A blocked stretch may take the whole day. */
export const MAX_BLOCK_MINUTES = 1440;

export const SLOT_MINUTES_OPTIONS = [5, 10, 15, 20, 30, 60] as const;

/** The agenda has one professional for now; the data already say whose each appointment is. */
export const DEFAULT_STAFF_ID = 'main';

/** Days one request of the agenda or of the free times may span. */
export const MAX_RANGE_DAYS = 62;

export const APPOINTMENT_STATUSES = [
  'pending',
  'confirmed',
  'done',
  'no_show',
  'cancelled',
] as const;

export const APPOINTMENT_STATUS_LABELS: Readonly<Record<AppointmentStatus, string>> = {
  pending: 'Por confirmar',
  confirmed: 'Confirmada',
  done: 'Atendida',
  no_show: 'No vino',
  cancelled: 'Cancelada',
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

const WORKDAY = [
  { start: '10:00', end: '14:00' },
  { start: '16:00', end: '20:00' },
];

export const DEFAULT_APPOINTMENT_SETTINGS: AppointmentSettings = {
  services: [],
  week: [WORKDAY, WORKDAY, WORKDAY, WORKDAY, WORKDAY, [{ start: '10:00', end: '14:00' }], []],
  exceptions: [],
  rules: {
    slotMinutes: 15,
    minNoticeMinutes: 60,
    maxDaysAhead: 30,
    cancelNoticeMinutes: 180,
    maxActivePerClient: 2,
    autoConfirm: true,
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
  },
  {
    id: 'corte-completo',
    name: 'Corte completo',
    minutes: 30,
    priceCents: 1600,
    fromPrice: false,
    online: true,
  },
  {
    id: 'corte-y-barba',
    name: 'Corte y barba',
    minutes: 45,
    priceCents: 2200,
    fromPrice: false,
    online: true,
  },
  {
    id: 'solo-barba',
    name: 'Solo barba',
    minutes: 20,
    priceCents: 1000,
    fromPrice: false,
    online: true,
  },
];
