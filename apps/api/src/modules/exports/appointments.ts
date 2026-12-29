import {
  APPOINTMENT_STATUS_LABELS,
  LIVE_APPOINTMENT_STATUSES,
  exportBlock,
  type AppointmentClient,
  type ExportBlockId,
  type ExportCell,
  type ExportColumn,
} from '@rayrecords/shared';
import type { AppointmentDoc } from '../../db/documents';
import { nowThere } from '../appointments/agenda';
import { listClients } from '../appointments/clients';
import type { BlockTable, ExportProvider } from './types';

type Row = Pick<
  AppointmentDoc,
  | 'date'
  | 'time'
  | 'minutes'
  | 'name'
  | 'phone'
  | 'email'
  | 'serviceName'
  | 'staffName'
  | 'priceCents'
  | 'status'
  | 'source'
>;

/** `2027-01-12` → `12/01/2027`, as every export writes the dates. */
const day = (date: string) => date.split('-').reverse().join('/');

const text = (label: string, wide = false): ExportColumn => ({
  label,
  kind: 'text',
  ...(wide && { wide }),
});
const date = (label: string): ExportColumn => ({ label, kind: 'date' });
const int = (label: string): ExportColumn => ({ label, kind: 'int' });
const money = (label: string): ExportColumn => ({ label, kind: 'money' });

/** Only what was attended is income. */
const incomeOf = (rows: readonly Row[]) =>
  rows.reduce((sum, row) => sum + (row.status === 'done' ? (row.priceCents ?? 0) : 0), 0);
const count = (rows: readonly Row[], status: Row['status']) =>
  rows.filter((row) => row.status === status).length;

const table = (
  id: ExportBlockId,
  columns: ExportColumn[],
  rows: ExportCell[][],
  footer: ExportCell[][],
): BlockTable => ({
  id,
  title: exportBlock(id).label,
  columns,
  rows,
  rowCount: rows.length,
  footer: rows.length > 0 ? footer : [],
});

/** Who each was with is told only in a team. */
function listTable(rows: readonly Row[]): BlockTable {
  const team = rows.some((row) => row.staffName);
  return table(
    'appointments.list',
    [
      date('Día'),
      text('Hora'),
      int('Minutos'),
      text('Cliente', true),
      text('Teléfono'),
      text('Email', true),
      text('Servicio', true),
      ...(team ? [text('Con')] : []),
      money('Precio'),
      text('Estado'),
      text('Reservada'),
    ],
    rows.map((row) => [
      day(row.date),
      row.time,
      row.minutes,
      row.name,
      row.phone ?? '',
      row.email ?? '',
      row.serviceName ?? '',
      ...(team ? [row.staffName ?? ''] : []),
      row.priceCents ?? null,
      APPOINTMENT_STATUS_LABELS[row.status],
      row.source === 'online' ? 'Online' : 'A mano',
    ]),
    [['Atendidas', '', null, '', '', '', '', ...(team ? [''] : []), incomeOf(rows), '', '']],
  );
}

function servicesTable(rows: readonly Row[]): BlockTable {
  const services = new Map<string, Row[]>();
  for (const row of rows) {
    const name = row.serviceName ?? '';
    const of = services.get(name);
    if (of) of.push(row);
    else services.set(name, [row]);
  }
  const cells = (label: string, of: readonly Row[]): ExportCell[] => [
    label,
    of.length,
    count(of, 'done'),
    count(of, 'no_show'),
    count(of, 'cancelled'),
    incomeOf(of),
  ];
  return table(
    'appointments.services',
    [
      text('Servicio', true),
      int('Citas'),
      int('Atendidas'),
      int('No vino'),
      int('Canceladas'),
      money('Ingresos'),
    ],
    [...services]
      .sort(([a, x], [b, y]) => incomeOf(y) - incomeOf(x) || a.localeCompare(b, 'es'))
      .map(([name, of]) => cells(name, of)),
    [cells('Total', rows)],
  );
}

function clientsTable(clients: readonly AppointmentClient[]): BlockTable {
  const sum = (of: (client: AppointmentClient) => number) =>
    clients.reduce((total, client) => total + of(client), 0);
  return table(
    'appointments.clients',
    [
      text('Cliente', true),
      text('Teléfono'),
      text('Email', true),
      int('Visitas'),
      int('No vino'),
      int('Canceladas'),
      money('Ingresos'),
      date('Última visita'),
    ],
    [...clients]
      .sort((a, b) => a.name.localeCompare(b.name, 'es'))
      .map((client) => [
        client.name,
        client.phone ?? '',
        client.email ?? '',
        client.visits,
        client.missed,
        client.cancelled,
        client.spentCents,
        client.lastVisit ? day(client.lastVisit) : '',
      ]),
    [
      [
        'Total',
        '',
        '',
        sum((c) => c.visits),
        sum((c) => c.missed),
        sum((c) => c.cancelled),
        sum((c) => c.spentCents),
        '',
      ],
    ],
  );
}

/**
 * The appointments provider: the appointments of the period one by one, what each service brought
 * in and who came. The income goes by the price of each appointment, not by what the till charged.
 */
export const appointmentExports: ExportProvider = {
  service: 'appointments',
  async open(c, { from, to }) {
    const days = { $gte: from, $lte: to };
    const rows = await c.appointments
      .find({ date: days, kind: 'appointment' })
      .sort({ date: 1, time: 1, _id: 1 })
      .toArray();
    const now = nowThere();
    const unmarked = rows.filter(
      (row) => row.date < now.date && LIVE_APPOINTMENT_STATUSES.includes(row.status),
    ).length;
    return {
      figures: [
        { label: 'Citas', kind: 'int', value: rows.length },
        { label: 'Atendidas', kind: 'int', value: count(rows, 'done') },
        { label: 'No vino', kind: 'int', value: count(rows, 'no_show') },
        { label: 'Ingresos', kind: 'money', value: incomeOf(rows) },
      ],
      checks: [
        {
          label: 'Citas pasadas sin marcar',
          ok: unmarked === 0,
          detail:
            unmarked === 0
              ? 'Todas dicen si se atendieron.'
              : `${unmarked === 1 ? 'Hay 1' : `Hay ${unmarked}`} sin «Atendida» ni «No vino»: no cuentan en los ingresos.`,
        },
      ],
      async table(id) {
        if (id === 'appointments.list') return listTable(rows);
        if (id === 'appointments.services') return servicesTable(rows);
        return clientsTable(await listClients(c, now, days));
      },
    };
  },
};
