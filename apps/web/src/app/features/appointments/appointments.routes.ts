import type { Routes } from '@angular/router';
import { providePrimeNgTheme } from '../../core/theme/provide-primeng';

/** The appointments area: the agenda, what the business offers, its hours and its public page. */
export const APPOINTMENT_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'agenda' },
  {
    path: 'agenda',
    title: 'Agenda · Citas · RayRecords',
    loadComponent: () => import('./agenda-page').then((m) => m.AgendaPage),
    providers: [providePrimeNgTheme()],
  },
  {
    path: 'servicios',
    title: 'Servicios · Citas · RayRecords',
    loadComponent: () => import('./services-page').then((m) => m.ServicesPage),
  },
  {
    path: 'horario',
    title: 'Horario · Citas · RayRecords',
    loadComponent: () => import('./schedule-page').then((m) => m.SchedulePage),
    providers: [providePrimeNgTheme()],
  },
  {
    path: 'pagina',
    title: 'Página pública · Citas · RayRecords',
    loadComponent: () => import('./public-page-page').then((m) => m.PublicPagePage),
  },
];
