import {
  Component,
  ElementRef,
  booleanAttribute,
  computed,
  effect,
  inject,
  input,
  model,
} from '@angular/core';
import { Router } from '@angular/router';
import type { ThemePreference } from '@rayrecords/shared';
import { AuthStore } from '../auth/auth.store';
import { BusinessStore } from '../business/business.store';
import { InspectorService } from '../inspector/inspector.service';
import { ThemeService } from '../theme/theme.service';
import { Icon } from '../ui/icon';
import type { IconName } from '../ui/tabler-icons.generated';
import { shownName } from '../user-name';
import { ACCOUNT_URL } from './areas';

const THEME_CHOICES: readonly { id: ThemePreference; label: string; icon: IconName }[] = [
  { id: 'light', label: 'Claro', icon: 'sun' },
  { id: 'dark', label: 'Oscuro', icon: 'moon' },
];

/**
 * The user (their initial, and their name where it fits) and the menu it opens: the account, the
 * theme and the session. It is the last row of the side bar, and with `compact` a round button at
 * the end of the top bar of a phone. While a password change is pending it only offers the theme
 * and the way out.
 */
@Component({
  selector: 'app-user-menu',
  imports: [Icon],
  host: {
    '[class.compact]': 'compact()',
    '(document:keydown.escape)': 'onEscape()',
    '(focusout)': 'onFocusOut($event)',
  },
  styleUrl: './user-menu.scss',
  template: `
    @if (auth.user(); as user) {
      <button
        type="button"
        class="user-button"
        aria-haspopup="true"
        aria-controls="user-menu-list"
        [attr.aria-expanded]="open()"
        [attr.aria-label]="'Menú de ' + name()"
        (click)="open.set(!open())"
      >
        <span class="avatar" aria-hidden="true">{{ initial() }}</span>
        @if (!compact()) {
          <span class="name truncate">{{ name() }}</span>
        }
      </button>

      <div class="actions" id="user-menu-list" [class.open]="open()">
        <div class="account">
          <span class="avatar lg" aria-hidden="true">{{ initial() }}</span>
          <span class="account-text">
            <span class="who truncate">{{ name() }}</span>
            <span class="app-name truncate">{{ user.email || '@' + user.username }}</span>
          </span>
          @if (business().logo; as logo) {
            <!-- The logo of the account's business lives here; the bar always shows the app's brand. -->
            <img class="business-logo" [src]="logo" [alt]="business().name || 'Logo'" />
          }
        </div>

        @if (user.impersonation) {
          <button type="button" class="menu-item stop-impersonation" (click)="stopImpersonation()">
            Volver a mi cuenta
            <app-icon name="arrow-back-up" />
          </button>
        } @else if (!user.mustChangePassword) {
          <button type="button" class="menu-item account-link" (click)="goToAccount()">
            Mi cuenta
            <app-icon name="user" />
          </button>
        }

        <div class="theme">
          <span class="theme-label" id="theme-label">Tema</span>
          <div class="segmented theme-choice" role="group" aria-labelledby="theme-label">
            <!-- The menu stays open: the change is seen at once and another can be tried. -->
            @for (choice of themeChoices; track choice.id) {
              <button
                type="button"
                [attr.aria-pressed]="theme.preference() === choice.id"
                (click)="theme.set(choice.id)"
              >
                <app-icon [name]="choice.icon" />
                {{ choice.label }}
              </button>
            }
          </div>
        </div>
        <label class="menu-item contrast-switch">
          Alto contraste
          <input
            type="checkbox"
            role="switch"
            [checked]="theme.contrast()"
            (change)="theme.setContrast(!theme.contrast())"
          />
        </label>

        @if (user.role === 'admin' && !user.mustChangePassword && auth.can('personal.lists')) {
          <button type="button" class="menu-item inspect" (click)="inspect()">
            Seleccionar un elemento
            <app-icon name="pointer" />
          </button>
        }
        <button
          type="button"
          class="menu-item logout"
          [attr.aria-label]="'Salir (' + user.username + ')'"
          (click)="logout()"
        >
          Cerrar sesión
          <app-icon name="logout" />
        </button>
      </div>
    }
  `,
})
export class UserMenu {
  protected readonly auth = inject(AuthStore);
  protected readonly business = inject(BusinessStore).business;
  protected readonly theme = inject(ThemeService);
  private readonly inspector = inject(InspectorService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** Only the initial, in a round button, with the menu under it. */
  readonly compact = input(false, { transform: booleanAttribute });
  readonly open = model(false);

  /** Light or dark; high contrast is a separate switch that works with both. */
  protected readonly themeChoices = THEME_CHOICES;
  protected readonly name = computed(() => {
    const user = this.auth.user();
    return user ? shownName(user) : '';
  });
  protected readonly initial = computed(
    () => this.name().trim().charAt(0).toLocaleUpperCase('es') || '?',
  );

  constructor() {
    // A press anywhere outside closes the menu. The listener exists only while it is open, so
    // ordinary clicks do not run any handler.
    effect((onCleanup) => {
      if (!this.open()) return;
      const close = (event: MouseEvent) => {
        if (!this.host.contains(event.target as Node)) this.open.set(false);
      };
      document.addEventListener('click', close);
      onCleanup(() => document.removeEventListener('click', close));
    });
  }

  protected onEscape(): void {
    if (!this.open()) return;
    this.open.set(false);
    // The focus must not stay on an option that is no longer there.
    if (document.activeElement?.closest('.actions')) {
      this.host.querySelector<HTMLElement>('.user-button')?.focus();
    }
  }

  /** The keyboard left the menu: it closes. A press on plain text moves the focus nowhere. */
  protected onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next && !this.host.contains(next)) this.open.set(false);
  }

  protected goToAccount(): void {
    this.open.set(false);
    void this.router.navigateByUrl(ACCOUNT_URL);
  }

  /** Back to the admin's own app from viewing it as another user. */
  protected stopImpersonation(): void {
    this.open.set(false);
    // A failure is told by the store.
    this.auth.stopImpersonation().subscribe({ error: () => undefined });
  }

  /** Starts picking an element (admins with the lists, where it is noted): the menu closes and the next press on the page picks. */
  protected inspect(): void {
    this.open.set(false);
    this.inspector.picking.set(true);
  }

  protected logout(): void {
    this.open.set(false);
    // The store opens the login screen from scratch, also on a network error.
    this.auth.logout().subscribe();
  }
}
