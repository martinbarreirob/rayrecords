import type { Routes } from '@angular/router';
import { providePrimeNgTheme } from '../../core/theme/provide-primeng';
import { ExportPage } from './export-page';

/** The export screen, with PrimeNG's theme for its period picker. */
export const EXPORT_ROUTES: Routes = [
  { path: '', component: ExportPage, providers: [providePrimeNgTheme()] },
];
