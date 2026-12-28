import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { PasswordTokenInfo } from '@rayrecords/shared';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorCode, apiErrorMessage } from '../../core/api/errors';
import { formatDateTime } from '../../core/format';
import { shownName } from '../../core/user-name';
import { checklistPasses, passwordChecklist } from '../account/account-logic';
import { PasswordChecklist, PasswordInput } from '../account/password-fields';

/** Where the page is: reading the link, a link that does not work, the form, or saving. */
export type ResetState =
  'loading' | 'ready' | 'missing' | 'used' | 'expired' | 'disabled' | 'failed';

/** What a refused link means: unknown (404), already used or expired (410), a disabled account (403). */
export function linkState(error: unknown): ResetState {
  const code = apiErrorCode(error);
  if (code === 'token_used') return 'used';
  if (code === 'token_expired') return 'expired';
  if (code === 'account_disabled') return 'disabled';
  if (error instanceof HttpErrorResponse && error.status === 404) return 'missing';
  return 'failed';
}

/** The explanation of each state where the link cannot be used. */
const STATE_MESSAGES: Partial<Record<ResetState, string>> = {
  missing: 'Este enlace no es válido. Comprueba que lo has copiado entero.',
  used: 'Este enlace ya se ha usado. Si necesitas cambiar la contraseña, pide otro a un administrador.',
  expired: 'Este enlace ha caducado. Pide a un administrador que te envíe uno nuevo.',
  disabled: 'Esta cuenta está desactivada. Habla con un administrador.',
  failed: 'No se pudo comprobar el enlace. Revisa tu conexión y vuelve a intentarlo.',
};

/**
 * The public page of a password link (`/restablecer?token=`): the invitation of a new user or the
 * reset an admin sent. It greets the user, takes the new password with its rules ticked live and,
 * once saved, sends to the login with a success message. The link works once; it does not sign in.
 */
@Component({
  selector: 'app-reset-password-page',
  imports: [RouterLink, PasswordInput, PasswordChecklist],
  styles: `
    @use './door';

    @include door.page;
    @include door.card;

    p {
      margin: 0;
    }

    .fields {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }

    .muted {
      color: var(--muted);
      font-size: var(--text-sm);
    }
  `,
  template: `
    <div class="door">
      <p class="brand" aria-hidden="true">
        <img src="logo.svg" alt="" width="40" height="40" />RayRecords
      </p>

      <section class="card" aria-labelledby="reset-title">
        @switch (state()) {
          @case ('loading') {
            <h1 id="reset-title">Comprobando el enlace…</h1>
            <p class="muted" role="status">Un momento.</p>
          }
          @case ('ready') {
            <h1 id="reset-title">{{ title() }}</h1>
            <p>Hola, {{ name() }}. {{ intro() }}</p>
            <form novalidate aria-label="Contraseña nueva" (submit)="submit($event)">
              <div class="fields">
                <app-password-input
                  label="Contraseña nueva"
                  inputId="reset-new"
                  name="newPassword"
                  describedBy="reset-rules"
                  [(value)]="password"
                />
                <app-password-input
                  label="Repite la contraseña"
                  inputId="reset-confirm"
                  name="confirmPassword"
                  [invalid]="confirm().length > 0 && confirm() !== password()"
                  [(value)]="confirm"
                />
                <app-password-checklist listId="reset-rules" [checks]="checks()" />
                @if (error(); as message) {
                  <p class="alert" role="alert">{{ message }}</p>
                }
                <button type="submit" class="btn primary" [disabled]="!ready() || busy()">
                  {{ busy() ? 'Guardando…' : 'Guardar contraseña' }}
                </button>
              </div>
            </form>
            <p class="muted">El enlace caduca el {{ expires() }}.</p>
          }
          @default {
            <h1 id="reset-title">El enlace no sirve</h1>
            <p class="alert" role="alert">{{ stateMessage() }}</p>
            <a class="btn" routerLink="/login">Ir a iniciar sesión</a>
          }
        }
      </section>
    </div>
  `,
})
export class ResetPasswordPage {
  private readonly api = inject(ApiClient);
  private readonly router = inject(Router);

  /** `?token=` from the address, bound by the router. */
  readonly token = input<string>();

  protected readonly state = signal<ResetState>('loading');
  protected readonly info = signal<PasswordTokenInfo | null>(null);
  protected readonly password = signal('');
  protected readonly confirm = signal('');
  protected readonly error = signal('');
  protected readonly busy = signal(false);

  protected readonly name = computed(() => {
    const info = this.info();
    return info ? shownName(info) : '';
  });
  protected readonly title = computed(() =>
    this.info()?.purpose === 'invite' ? 'Bienvenido a RayRecords' : 'Elige una contraseña nueva',
  );
  protected readonly intro = computed(() =>
    this.info()?.purpose === 'invite'
      ? `Elige la contraseña con la que entrarás como «${this.info()?.username}».`
      : `Escribe la contraseña nueva de «${this.info()?.username}».`,
  );
  protected readonly expires = computed(() => formatDateTime(this.info()?.expiresAt));
  protected readonly stateMessage = computed(() => STATE_MESSAGES[this.state()] ?? '');
  protected readonly checks = computed(() =>
    passwordChecklist(this.password(), this.confirm(), { username: this.info()?.username ?? '' }),
  );
  protected readonly ready = computed(() => checklistPasses(this.checks()));

  constructor() {
    effect(() => {
      const token = this.token();
      untracked(() => this.read(token));
    });
  }

  private read(token: string | undefined): void {
    if (!token) {
      this.state.set('missing');
      return;
    }
    this.state.set('loading');
    this.api.passwordTokenInfo(token).subscribe({
      next: (info) => {
        this.info.set(info);
        this.state.set('ready');
      },
      error: (error: unknown) => this.state.set(linkState(error)),
    });
  }

  protected submit(event: Event): void {
    event.preventDefault();
    const token = this.token();
    if (!token || !this.ready() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.api.setPasswordWithToken(token, this.password()).subscribe({
      next: () => void this.router.navigate(['/login'], { queryParams: { restablecida: '1' } }),
      error: (error: unknown) => {
        this.busy.set(false);
        const state = linkState(error);
        // The link stopped working meanwhile (used in another tab, expired): say so instead.
        if (state !== 'failed') this.state.set(state);
        else this.error.set(apiErrorMessage(error, 'No se pudo guardar la contraseña.'));
      },
    });
  }
}
