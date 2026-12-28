import { definePreset } from '@primeuix/themes';
import Aura from '@primeuix/themes/aura';

/**
 * PrimeNG preset: starts from Aura and only sets the accent scale (the blue of the app). Surface, text and border
 * colors come from our tokens (styles/_primeng.scss), not from here, so there is a single source.
 */
export const RayRecordsPreset = definePreset(Aura, {
  semantic: {
    primary: {
      50: '#eef5ff',
      100: '#dbe9ff',
      200: '#a9cbff',
      300: '#74b7ff',
      400: '#3d8bff',
      500: '#0a6cff',
      600: '#0060ea',
      700: '#0050c6',
      800: '#00429e',
      900: '#15366a',
      950: '#0c2246',
    },
  },
});
