import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import type { AdminUserDetail, PasswordLink } from '@rayrecords/shared';
import { DialogModule } from 'primeng/dialog';
import type { Observable } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { AuthStore } from '../../core/auth/auth.store';
import { formatDateTime } from '../../core/format';
import { Icon } from '../../core/ui/icon';
import { NoticeService } from '../../core/ui/notice.service';
import { shownName } from '../../core/user-name';
import { CopyField } from './copy-field';
import { Pending } from './pending';
import { TempPasswordField, temporaryPasswordOk } from './temp-password-field';
import { deleteBlockedReason, generatePassword } from './users-logic';

/** The reason the own account is handled from «Mi cuenta» and not from here. */
export const OWN_ACCOUNT = 'Es tu propia cuenta: hazlo desde «Mi cuenta».';

/**
 * The Seguridad tab of the user page: a pending «forgot password» request as a callout on top; a
 * reset link to copy, a temporary password, unlocking and closing their sessions; the facts of their
 * sign-ins; and, last, the deletion (typing the username; never for the primary account).
 */
@Component({
  selector: 'app-user-security-tab',
  imports: [FormsModule, DialogModule, Icon, CopyField, TempPasswordField],
  styleUrl: './user-tab.scss',
  styles: `
    @use '../../core/ui/breakpoints' as bp;

    /* A pending «forgot password» request, with the action that resolves it. */
    .reset-request {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2) var(--space-3);
      margin: 0 0 var(--gap);
    }

    .danger-zone h2 {
      color: var(--danger);
    }

    .confirm-form {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }

    .foot {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: var(--space-2);
    }

    @include bp.below(tablet) {
      .foot .btn {
        flex: 1 1 auto;
      }
    }
  `,
  template: `
    @if (user().passwordResetRequestedAt; as requestedAt) {
      <div class="alert warning reset-request" role="status">
        <span>Solicitó restablecer la contraseña el {{ when(requestedAt) }}.</span>
        <button
          type="button"
          class="btn sm"
          [disabled]="security.busy() || self()"
          (click)="createResetLink()"
        >
          <app-icon name="link" />
          Crear enlace para restablecer
        </button>
      </div>
    }
    <div class="two">
      <section class="card" aria-labelledby="user-security">
        <h2 id="user-security">Contraseña y sesiones</h2>
        @if (self()) {
          <p class="hint">{{ ownAccount }}</p>
        }
        <div class="action-list">
          <button
            type="button"
            class="action-row reset-link"
            [disabled]="security.busy() || self()"
            (click)="createResetLink()"
          >
            <app-icon name="link" />
            Crear enlace para restablecer
          </button>
          <button
            type="button"
            class="action-row temp-password"
            [disabled]="security.busy() || self()"
            [attr.aria-expanded]="passwordOpen()"
            (click)="openPassword()"
          >
            <app-icon name="key" />
            Asignar contraseña temporal
          </button>
          @if (user().locked) {
            <button
              type="button"
              class="action-row unlock"
              [disabled]="security.busy()"
              (click)="unlock()"
            >
              <app-icon name="lock-open" />
              Desbloquear
            </button>
          }
          <button
            type="button"
            class="action-row revoke-sessions"
            [disabled]="security.busy() || self() || (user().activeSessions === 0 && !user().demo)"
            (click)="revokeSessions()"
          >
            <app-icon name="logout" />
            Cerrar todas sus sesiones
          </button>
        </div>

        @if (link(); as current) {
          <app-copy-field
            label="Enlace para restablecer la contraseña"
            inputId="user-reset-link"
            [value]="current.url"
          />
          <p class="hint">
            Solo se muestra ahora. Caduca el {{ when(current.expiresAt) }} y sirve una vez; los
            enlaces anteriores dejan de funcionar.
          </p>
        }

        @if (passwordOpen()) {
          <form class="confirm-form" novalidate (submit)="setPassword($event)">
            <app-temp-password-field
              inputId="user-temp-password"
              rulesId="user-temp-rules"
              [username]="user().username"
              [(value)]="password"
            />
            <p class="hint">
              Se cierran sus sesiones y tendrá que cambiarla al entrar. Cópiala antes de asignarla.
            </p>
            <div class="actions">
              <button type="button" class="btn" (click)="passwordOpen.set(false)">Cancelar</button>
              <button
                type="submit"
                class="btn primary"
                [disabled]="security.busy() || !passwordReady()"
              >
                Asignar contraseña
              </button>
            </div>
          </form>
        }
        @if (assigned(); as value) {
          <app-copy-field label="Contraseña asignada" inputId="user-assigned" [value]="value" />
        }
        @if (security.error(); as message) {
          <p class="alert" role="alert">{{ message }}</p>
        }
      </section>

      <div class="column">
        <section class="card" aria-labelledby="user-access-facts">
          <h2 id="user-access-facts">Accesos</h2>
          <dl class="fields">
            <div>
              <dt>Último acceso</dt>
              <dd>{{ user().lastLoginAt ? when(user().lastLoginAt!) : 'Nunca' }}</dd>
            </div>
            <div>
              <dt>Sesiones abiertas</dt>
              <dd class="sessions-count">
                {{
                  user().activeSessions === 1
                    ? '1 sesión abierta'
                    : user().activeSessions + ' sesiones abiertas'
                }}
              </dd>
            </div>
            <div>
              <dt>Contraseña</dt>
              <dd>
                {{
                  user().passwordChangedAt ? 'Cambiada el ' + when(user().passwordChangedAt!) : '—'
                }}
              </dd>
            </div>
            @if (user().locked && user().lockedUntil) {
              <div>
                <dt>Bloqueada hasta</dt>
                <dd>{{ when(user().lockedUntil!) }}</dd>
              </div>
            } @else if (user().failedLogins > 0) {
              <div>
                <dt>Intentos fallidos seguidos</dt>
                <dd>{{ user().failedLogins }}</dd>
              </div>
            }
          </dl>
        </section>

        @if (!user().primary) {
          <section class="card danger-zone" aria-labelledby="user-danger">
            <h2 id="user-danger">Zona de peligro</h2>
            <p class="hint">
              Eliminar el usuario borra su cuenta y todos sus datos (notas, listas, gastos…). No se
              puede deshacer: hay que escribir su nombre de usuario para confirmar.
            </p>
            @if (deleteReason(); as reason) {
              <p class="hint delete-reason">{{ reason }}</p>
            }
            <div class="actions">
              <button
                type="button"
                class="btn danger delete"
                [disabled]="removal.busy() || !!deleteReason()"
                (click)="openDelete()"
              >
                <app-icon name="trash" />
                Eliminar usuario
              </button>
            </div>
          </section>
        }
      </div>
    </div>

    <p-dialog
      header="Eliminar usuario"
      [visible]="deleteOpen()"
      (visibleChange)="$event || closeDelete()"
      [modal]="true"
      [draggable]="false"
      [style]="{ width: 'min(480px, 94vw)' }"
      [breakpoints]="{ '767px': '100vw' }"
      appendTo="body"
      styleClass="delete-user-dialog"
    >
      <form id="delete-user-form" class="confirm-form" novalidate (submit)="remove($event)">
        <p>Se borrarán la cuenta de «{{ name() }}» y todos sus datos. No se puede deshacer.</p>
        <label class="field">
          <span
            >Escribe <strong>{{ user().username }}</strong> para confirmar</span
          >
          <input
            id="delete-confirm"
            class="input"
            name="confirmUsername"
            autocomplete="off"
            autocapitalize="none"
            spellcheck="false"
            [ngModel]="confirmText()"
            [ngModelOptions]="{ standalone: true }"
            (ngModelChange)="confirmText.set($event ?? '')"
          />
        </label>
        @if (removal.error(); as message) {
          <p class="alert" role="alert">{{ message }}</p>
        }
      </form>
      <ng-template #footer>
        <div class="foot">
          <button type="button" class="btn" (click)="closeDelete()">Cancelar</button>
          <button
            type="submit"
            form="delete-user-form"
            class="btn danger confirm-delete"
            [disabled]="removal.busy() || !confirmMatches()"
          >
            Eliminar definitivamente
          </button>
        </div>
      </ng-template>
    </p-dialog>
  `,
})
export class UserSecurityTab {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthStore);
  private readonly notices = inject(NoticeService);
  private readonly router = inject(Router);

  readonly user = input.required<AdminUserDetail>();
  /** The header's shortcut was pressed: create the reset link as soon as the tab shows. */
  readonly resetRequested = input(false);
  /** The requested reset link is on its way (the page forgets the request). */
  readonly resetStarted = output<void>();
  /** The user as the server has it after an action. */
  readonly changed = output<AdminUserDetail>();

  protected readonly ownAccount = OWN_ACCOUNT;
  protected readonly when = formatDateTime;

  protected readonly security = new Pending();
  protected readonly removal = new Pending();

  protected readonly link = signal<PasswordLink | null>(null);
  protected readonly passwordOpen = signal(false);
  protected readonly password = signal('');
  protected readonly assigned = signal('');
  protected readonly deleteOpen = signal(false);
  protected readonly confirmText = signal('');

  protected readonly name = computed(() => shownName(this.user()));
  protected readonly self = computed(() => this.user().id === this.auth.user()?.id);
  protected readonly deleteReason = computed(() =>
    deleteBlockedReason(this.user(), this.auth.user()?.id ?? ''),
  );
  protected readonly passwordReady = computed(() =>
    temporaryPasswordOk(this.password(), this.user().username),
  );
  /** The username typed again, capitals aside (usernames are unique case-insensitively). */
  protected readonly confirmMatches = computed(
    () => this.confirmText().trim().toLowerCase() === this.user().username.toLowerCase(),
  );

  constructor() {
    // While another security action runs the shortcut waits for it instead of being dropped; it
    // runs once per press (the input only turns false when the page hears `resetStarted`).
    let handled = false;
    effect(() => {
      if (!this.resetRequested()) {
        handled = false;
        return;
      }
      if (handled || this.security.busy()) return;
      handled = true;
      untracked(() => {
        this.resetStarted.emit();
        this.createResetLink();
      });
    });
  }

  /** Runs a security action; on success, `done` shows its outcome. */
  private secure<T>(request: Observable<T>, done: (result: T) => void): void {
    this.security.run(request, 'No se pudo completar la acción.', done);
  }

  protected createResetLink(): void {
    this.passwordOpen.set(false);
    this.assigned.set('');
    this.secure(this.api.resetLink(this.user().id), ({ user, ...link }) => {
      this.link.set(link);
      // The server resolved the user's request with it.
      this.changed.emit(user);
      this.notices.show('Enlace creado: cópialo y envíaselo.', 'check');
    });
  }

  protected openPassword(): void {
    this.link.set(null);
    this.assigned.set('');
    this.passwordOpen.set(true);
    if (!this.password()) this.password.set(generatePassword(this.user().username));
  }

  protected setPassword(event: Event): void {
    event.preventDefault();
    if (!this.passwordReady()) return;
    const password = this.password();
    this.secure(this.api.setTemporaryPassword(this.user().id, password), (user) => {
      this.passwordOpen.set(false);
      this.password.set('');
      this.assigned.set(password);
      this.changed.emit(user);
      this.notices.show('Contraseña temporal asignada.', 'check');
    });
  }

  protected unlock(): void {
    this.secure(this.api.unlockUser(this.user().id), (user) => {
      this.changed.emit(user);
      this.notices.show('Cuenta desbloqueada.', 'check');
    });
  }

  protected revokeSessions(): void {
    this.secure(this.api.revokeUserSessions(this.user().id), ({ closed, user }) => {
      this.changed.emit(user);
      const sessions =
        closed === 1 ? 'Se ha cerrado 1 sesión' : `Se han cerrado ${closed} sesiones`;
      this.notices.show(
        user.demo ? `${sessions}. Sus enlaces de acceso ya no sirven.` : `${sessions}.`,
        'check',
      );
    });
  }

  protected openDelete(): void {
    this.confirmText.set('');
    this.removal.error.set('');
    this.deleteOpen.set(true);
  }

  protected closeDelete(): void {
    this.deleteOpen.set(false);
    this.confirmText.set('');
  }

  protected remove(event: Event): void {
    event.preventDefault();
    if (!this.confirmMatches()) return;
    const user = this.user();
    // The stored username: old accounts may keep capitals, and the API compares with it.
    this.removal.run(
      this.api.deleteUser(user.id, user.username),
      'No se pudo eliminar el usuario.',
      () => {
        this.deleteOpen.set(false);
        this.notices.show(`Usuario «${user.username}» eliminado.`, 'check');
        void this.router.navigateByUrl('/admin/usuarios');
      },
    );
  }
}
