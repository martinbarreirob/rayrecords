import { Injectable, Injector, computed, effect, inject, signal, untracked } from '@angular/core';
import type { ThemePreference, UpdateUser } from '@rayrecords/shared';
import { ApiClient } from '../api/api-client';
import { AuthStore } from '../auth/auth.store';
import { readStored, writeStored } from '../storage';
import { viewTransition } from '../ui/view-transition';

export type Theme = 'light' | 'dark';

/** Where this browser remembers the last known preference (see `theme-init.js`). */
export const THEME_CACHE_KEY = 'rayrecords.theme';
/** Same, for high contrast (`'1'` when it is on). */
export const CONTRAST_CACHE_KEY = 'rayrecords.contrast';

/**
 * Light/dark theme. The default is the light one. Picking a theme saves it in the user's account,
 * so it comes back on every device. "system" (follow the device live) is no longer offered, but accounts that saved it keep working.
 *
 * The account is the source of truth. The browser also keeps a copy, only so that
 * `theme-init.js` can paint the right theme before Angular boots and before the session is
 * known; it is corrected as soon as the user arrives.
 *
 * High contrast is a separate switch that works with either theme: stronger borders, text and
 * surfaces, so sections stay apart on screens that wash out the soft greys. It is saved the same way.
 *
 * The theme is applied as `data-theme` on <html> and high contrast as `data-contrast="high"`;
 * the tokens (styles/_tokens.scss) and PrimeNG read them.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly auth = inject(AuthStore);
  private readonly injector = inject(Injector);

  private readonly systemDark = signal(false);
  /** What the user wants: the system's theme or a fixed one. */
  readonly preference = signal<ThemePreference>(readCache());
  /** High contrast on or off, on top of the theme. */
  readonly contrast = signal(readStored(CONTRAST_CACHE_KEY) === '1');

  /** Theme actually being shown. */
  readonly resolved = computed<Theme>(() => {
    const preference = this.preference();
    return preference === 'system' ? (this.systemDark() ? 'dark' : 'light') : preference;
  });

  /** Name of the theme being shown ("Claro" or "Oscuro"). */
  readonly label = computed(() => (this.resolved() === 'dark' ? 'Oscuro' : 'Claro'));

  constructor() {
    // `matchMedia` does not exist in jsdom (tests); it stays light there.
    const query = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (query) {
      this.systemDark.set(query.matches);
      query.addEventListener('change', (event) => this.systemDark.set(event.matches));
    }

    // The account decides: when the user arrives (login or an existing session), use its theme.
    effect(() => {
      const user = this.auth.user();
      if (user)
        untracked(() => {
          this.apply(user.theme ?? 'light');
          this.applyContrast(user.contrast ?? false);
        });
    });

    effect(() => this.paint());
  }

  /** Light becomes dark and dark becomes light; the choice is saved. */
  toggle(): void {
    this.set(this.resolved() === 'dark' ? 'light' : 'dark');
  }

  /** Picks a theme (or "system") and saves it in the account when there is a session. */
  set(preference: ThemePreference): void {
    this.crossfade(() => this.apply(preference));
    if (this.auth.user()?.theme !== preference) this.save({ theme: preference });
  }

  /** Turns high contrast on or off and saves it in the account when there is a session. */
  setContrast(on: boolean): void {
    this.crossfade(() => this.applyContrast(on));
    if (this.auth.user()?.contrast !== on) this.save({ contrast: on });
  }

  /** Shown at once; if saving fails the change stays for this visit and the account keeps its own. */
  private save(changes: UpdateUser): void {
    // An admin viewing the app as another user tries a theme for this visit only: the preference
    // belongs to that user, and the API would refuse to change it.
    if (!this.auth.user() || this.auth.impersonation()) return;
    this.injector
      .get(ApiClient)
      .updateMe(changes)
      .subscribe({
        next: (saved) => this.auth.user.set(saved),
        error: () => undefined,
      });
  }

  /** Writes the theme and the contrast on <html>. */
  private paint(): void {
    const html = document.documentElement;
    html.setAttribute('data-theme', this.resolved());
    if (this.contrast()) html.setAttribute('data-contrast', 'high');
    else html.removeAttribute('data-contrast');
  }

  /**
   * A change the user makes fades from one look to the other. The theme that comes with the account
   * changes at once.
   */
  private crossfade(change: () => void): void {
    viewTransition(() => {
      change();
      this.paint();
    });
  }

  private apply(preference: ThemePreference): void {
    this.preference.set(preference);
    writeCache(preference);
  }

  private applyContrast(on: boolean): void {
    this.contrast.set(on);
    writeStored(CONTRAST_CACHE_KEY, on ? '1' : '0');
  }
}

function readCache(): ThemePreference {
  const value = readStored(THEME_CACHE_KEY);
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'light';
}

/** The last preference this browser saw, so the first paint matches it. */
function writeCache(preference: ThemePreference): void {
  writeStored(THEME_CACHE_KEY, preference);
}
