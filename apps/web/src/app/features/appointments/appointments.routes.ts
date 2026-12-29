import type { Routes } from '@angular/router';
import { providePrimeNgTheme } from '../../core/theme/provide-primeng';

/**
 * The appointments area: the agenda, with the hours of each day, the clients, the people of a team,
 * what the business offers, its public page and the exports.
 */
export const APPOINTMENT_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'agenda' },
  {
    path: 'agenda',
    title: 'Agenda · Citas · RayRecords',
    loadComponent: () => import('./agenda-page').then((m) => m.AgendaPage),
    providers: [providePrimeNgTheme()],
  },
  {
    path: 'clientes',
    title: 'Clientes · Citas · RayRecords',
    loadComponent: () => import('./clients-page').then((m) => m.ClientsPage),
  },
  {
    path: 'personal',
    title: 'Personal · Citas · RayRecords',
    loadComponent: () => import('./staff-page').then((m) => m.StaffPage),
    providers: [providePrimeNgTheme()],
  },
  {
    path: 'servicios',
    title: 'Servicios · Citas · RayRecords',
    loadComponent: () => import('./services-page').then((m) => m.ServicesPage),
    providers: [providePrimeNgTheme()],
  },
  {
    path: 'pagina',
    title: 'Página pública · Citas · RayRecords',
    loadComponent: () => import('./public-page-page').then((m) => m.PublicPagePage),
  },
  {
    path: 'exportacion',
    title: 'Exportación · Citas · RayRecords',
    loadComponent: () => import('../exports/export-page').then((m) => m.ExportPage),
    data: { service: 'appointments' },
    providers: [providePrimeNgTheme()],
  },
];
