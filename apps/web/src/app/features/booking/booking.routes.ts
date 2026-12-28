import type { Routes } from '@angular/router';

/** The public booking page of a business and, by its private link, one appointment. No session. */
export const BOOKING_ROUTES: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Reservar cita',
    loadComponent: () => import('./booking-page').then((m) => m.BookingPageView),
  },
  {
    path: 'cita/:token',
    title: 'Tu cita',
    loadComponent: () => import('./booked-page').then((m) => m.BookedPage),
  },
  {
    path: 'privacidad',
    title: 'Privacidad',
    loadComponent: () => import('./privacy-page').then((m) => m.PrivacyPage),
  },
  { path: '**', redirectTo: '' },
];
