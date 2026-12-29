import { Component, computed, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  DEFAULT_NEW_USER_SECTIONS,
  BASE_SECTIONS,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  USERNAME_RE,
  sectionsProblem,
  type AdminCreateUser,
  type AdminUserDetail,
  type PasswordLink,
  type SectionId,
  type UserRole,
} from '@rayrecords/shared';
import { DialogModule } from 'primeng/dialog';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorMessage, takenField } from '../../core/api/errors';
import { formatDateTime } from '../../core/format';
import { ROLE_LABELS, shownName } from '../../core/user-name';
import { contactChanges, contactDraftOf } from '../account/account-logic';
import { CopyField } from './copy-field';
import { ServiceCards } from './service-cards';
import { TempPasswordField, temporaryPasswordOk } from './temp-password-field';
import { generatePassword, sameSections } from './users-logic';

/** How the new user gets in: a link to choose their password, or a temporary one. */
export type AccessMode = 'invite' | 'password';

/** A username as the API takes it (after lowercasing). */
function validUsername(username: string): boolean {
  return (
    username.length >= USERNAME_MIN_LENGTH &&
    username.length <= USERNAME_MAX_LENGTH &&
    USERNAME_RE.test(username)
  );
}

/** What a new account of that role has before anything is chosen. */
function startingSections(role: UserRole): SectionId[] {
  return [...(role === 'admin' ? BASE_SECTIONS : DEFAULT_NEW_USER_SECTIONS)];
}

/** What the dialog shows once the user exists: the link (or password) to hand over, only now. */
interface Created {
  user: AdminUserDetail;
  invite?: PasswordLink;
  password?: string;
}

/** A field (or the services group) a validation message is about. */
type Field = 'username' | 'email' | 'phone' | 'password' | 'services';

/**
 * «Nuevo usuario»: the identity and contact, the role, the services as cards (Personal to start
 * with; every one for an admin) and how they will get in. After creating it, the invitation link (or
 * the temporary password) shows once with a button to copy it; it cannot be seen again. On a phone it fills the
 * screen; with something typed or chosen (or the link on view) a click outside does not close it and Escape
 * asks first. The page renders it only while it is open, so each opening starts clean.
 */
@Component({
  selector: 'app-new-user-dialog',
  host: { '(document:keydown.escape)': 'onEscape($event)' },
  imports: [DialogModule, FormsModule, CopyField, ServiceCards, TempPasswordField],
  styles: `
    form,
    .created {
      display: flex;
      flex-direction: column;
      gap: var(--space-5);
    }

    .grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--space-3);
    }

    fieldset {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }

    .alert {
      margin: 0;
    }

    .foot {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
      gap: var(--space-2);
    }

    .foot .alert {
      flex: 1 1 100%;
    }

    @media (width <= 767px) {
      .grid {
        grid-template-columns: minmax(0, 1fr);
      }

      .foot .btn {
        flex: 1 1 auto;
      }
    }
  `,
  template: `
    <p-dialog
      [header]="created() ? 'Usuario creado' : 'Nuevo usuario'"
      [visible]="true"
      (visibleChange)="$event || close()"
      (onShow)="focusUsername()"
      [modal]="true"
      [draggable]="false"
      [dismissableMask]="!guarded()"
      [closeOnEscape]="false"
      [style]="{ width: 'min(600px, 94vw)' }"
      [breakpoints]="{ '767px': '100vw' }"
      appendTo="body"
      styleClass="new-user-dialog"
    >
      @if (created(); as done) {
        <div class="created">
          <p class="alert success" role="status">«{{ name(done.user) }}» ya tiene cuenta.</p>
          @if (done.invite; as invite) {
            <app-copy-field
              label="Enlace de invitación"
              inputId="new-user-invite"
              [value]="invite.url"
            />
            <p class="hint">
              Envíaselo por el medio que prefieras. Solo se muestra ahora: si se pierde, crea otro
              desde su ficha. Caduca el {{ when(invite.expiresAt) }} y sirve una sola vez.
            </p>
          } @else if (done.password) {
            <app-copy-field
              label="Contraseña temporal"
              inputId="new-user-password"
              [value]="done.password"
            />
            <p class="hint">
              Dásela en persona o por un medio seguro. Tendrá que cambiarla al entrar por primera
              vez.
            </p>
          }
        </div>
      } @else {
        <form id="new-user-form" novalidate (submit)="save($event)">
          <div class="grid">
            <label class="float-field">
              <input
                id="new-user-username"
                class="input"
                name="username"
                autocomplete="off"
                autocapitalize="none"
                spellcheck="false"
                placeholder="ana"
                maxlength="64"
                [attr.aria-invalid]="invalid() === 'username' ? 'true' : null"
                [attr.aria-describedby]="invalid() === 'username' ? 'new-user-error' : null"
                [ngModel]="username()"
                (ngModelChange)="username.set($event ?? '')"
              />
              <span class="float-label">Usuario (para entrar)</span>
            </label>
            <label class="float-field">
              <input
                class="input"
                name="displayName"
                autocomplete="off"
                placeholder="Ana García"
                maxlength="80"
                [ngModel]="displayName()"
                (ngModelChange)="displayName.set($event ?? '')"
              />
              <span class="float-label">Nombre visible (opcional)</span>
            </label>
            <label class="float-field">
              <input
                class="input"
                name="email"
                type="email"
                inputmode="email"
                autocomplete="off"
                autocapitalize="none"
                spellcheck="false"
                placeholder="ana@ejemplo.es"
                maxlength="254"
                [attr.aria-invalid]="invalid() === 'email' ? 'true' : null"
                [attr.aria-describedby]="invalid() === 'email' ? 'new-user-error' : null"
                [ngModel]="email()"
                (ngModelChange)="email.set($event ?? '')"
              />
              <span class="float-label">Correo (opcional)</span>
            </label>
            <label class="float-field">
              <input
                class="input"
                name="phone"
                type="tel"
                inputmode="tel"
                autocomplete="off"
                placeholder="600 123 456"
                maxlength="32"
                [attr.aria-invalid]="invalid() === 'phone' ? 'true' : null"
                [attr.aria-describedby]="invalid() === 'phone' ? 'new-user-error' : null"
                [ngModel]="phone()"
                (ngModelChange)="phone.set($event ?? '')"
              />
              <span class="float-label">Teléfono (opcional)</span>
            </label>
          </div>

          <fieldset>
            <legend id="new-user-role">Rol</legend>
            <div class="segmented" role="group" aria-labelledby="new-user-role">
              @for (option of roles; track option) {
                <button
                  type="button"
                  [attr.aria-pressed]="role() === option"
                  (click)="setRole(option)"
                >
                  {{ roleLabels[option] }}
                </button>
              }
            </div>
          </fieldset>

          <fieldset>
            <legend id="new-user-services">Servicios</legend>
            <app-service-cards
              idPrefix="new-user-service"
              [admin]="role() === 'admin'"
              [(sections)]="sections"
              [invalid]="invalid() === 'services'"
              [describedBy]="invalid() === 'services' ? 'new-user-error' : null"
            />
          </fieldset>

          <fieldset>
            <legend id="new-user-access">Acceso</legend>
            <div class="segmented" role="group" aria-labelledby="new-user-access">
              <button
                type="button"
                [attr.aria-pressed]="access() === 'invite'"
                (click)="access.set('invite')"
              >
                Enlace de invitación
              </button>
              <button
                type="button"
                [attr.aria-pressed]="access() === 'password'"
                (click)="usePassword()"
              >
                Contraseña temporal
              </button>
            </div>
            @if (access() === 'invite') {
              <p class="hint">
                Al crearlo verás un enlace para que elija su contraseña. Caduca a los 7 días.
              </p>
            } @else {
              <app-temp-password-field
                inputId="new-user-password-input"
                rulesId="new-user-rules"
                errorId="new-user-error"
                [username]="cleanUsername()"
                [invalid]="invalid() === 'password'"
                [(value)]="password"
              />
              <p class="hint">Tendrá que cambiarla la primera vez que entre.</p>
            }
          </fieldset>
        </form>
      }

      <ng-template #footer>
        <div class="foot">
          @if (error(); as message) {
            <p id="new-user-error" class="alert" role="alert">{{ message }}</p>
          }
          @if (leaving()) {
            <p class="alert leaving" role="alert">
              {{
                created()
                  ? 'El enlace o la contraseña no se volverán a mostrar. ¿Cerrar de todos modos?'
                  : 'Se perderá lo que has rellenado. ¿Cerrar de todos modos?'
              }}
            </p>
            <button type="button" class="btn stay" (click)="leaving.set(false)">Seguir aquí</button>
            <button type="button" class="btn danger leave" (click)="close()">Cerrar</button>
          } @else if (created()) {
            <button type="button" class="btn primary" (click)="close()">Listo</button>
          } @else {
            <button type="button" class="btn" (click)="close()">Cancelar</button>
            <button type="submit" class="btn primary" form="new-user-form" [disabled]="saving()">
              {{ saving() ? 'Creando…' : 'Crear usuario' }}
            </button>
          }
        </div>
      </ng-template>
    </p-dialog>
  `,
})
export class NewUserDialog {
  private readonly api = inject(ApiClient);

  /** The user was created (the page adds them to its table at once). */
  readonly created$ = output<AdminUserDetail>({ alias: 'created' });
  readonly closed = output<void>();

  protected readonly roles: readonly UserRole[] = ['user', 'admin'];
  protected readonly roleLabels = ROLE_LABELS;
  protected readonly when = formatDateTime;
  protected readonly name = shownName;

  protected readonly username = signal('');
  protected readonly displayName = signal('');
  protected readonly email = signal('');
  protected readonly phone = signal('');
  protected readonly role = signal<UserRole>('user');
  protected readonly sections = signal(startingSections('user'));
  protected readonly access = signal<AccessMode>('invite');
  protected readonly password = signal('');
  protected readonly invalid = signal<Field | null>(null);
  /** Escape was pressed with something to lose: the footer asks before closing. */
  protected readonly leaving = signal(false);
  protected readonly error = signal('');
  protected readonly saving = signal(false);
  protected readonly created = signal<Created | null>(null);

  /** The username as it will be stored (the password must not contain it). */
  protected readonly cleanUsername = computed(() => this.username().trim().toLowerCase());

  /** The sections differ from what an account of that role starts with. */
  private readonly sectionsChanged = computed(
    () => !sameSections(this.sections(), startingSections(this.role())),
  );

  /**
   * Something typed or chosen (a role other than «Usuario», services other than the default): a
   * click outside does not throw it away.
   */
  protected readonly dirty = computed(
    () =>
      this.username() !== '' ||
      this.displayName() !== '' ||
      this.email() !== '' ||
      this.phone() !== '' ||
      this.password() !== '' ||
      this.role() !== 'user' ||
      this.sectionsChanged(),
  );

  /** Closing now would lose typed input or the one-time link: neither Escape nor a click outside do it. */
  protected readonly guarded = computed(() => this.dirty() || this.created() !== null);

  /**
   * Escape is handled here, not by the dialog (which decides whether to listen when it opens): with
   * nothing to lose it closes, otherwise the footer asks first.
   */
  protected onEscape(event: Event): void {
    if (this.leaving()) return;
    event.preventDefault();
    if (this.guarded()) this.leaving.set(true);
    else this.close();
  }

  protected focusUsername(): void {
    document.getElementById('new-user-username')?.focus();
  }

  /** Each role starts with its own sections, until the cards are touched. */
  protected setRole(role: UserRole): void {
    const untouched = !this.sectionsChanged();
    this.role.set(role);
    if (untouched) this.sections.set(startingSections(role));
  }

  protected usePassword(): void {
    this.access.set('password');
    if (!this.password()) this.password.set(generatePassword(this.cleanUsername()));
  }

  protected close(): void {
    this.closed.emit();
  }

  /** The request to send, or the problem that keeps it from being sent. */
  private build(): AdminCreateUser | { field: Field; message: string } {
    const username = this.cleanUsername();
    if (!validUsername(username)) {
      return {
        field: 'username',
        message:
          'El usuario lleva de 3 a 64 caracteres: letras minúsculas, cifras, puntos, guiones y guiones bajos.',
      };
    }
    const contact = contactChanges(
      null,
      contactDraftOf({
        displayName: this.displayName(),
        email: this.email(),
        phone: this.phone(),
      }),
    );
    if (contact.error) {
      const field = contact.error.field === 'phone' ? 'phone' : 'email';
      return { field, message: contact.error.message };
    }
    if (sectionsProblem(this.role(), this.sections())) {
      return { field: 'services', message: 'Marca al menos una sección.' };
    }
    if (this.access() === 'password' && !temporaryPasswordOk(this.password(), username)) {
      return { field: 'password', message: 'La contraseña temporal no cumple los requisitos.' };
    }
    const { displayName, email, phone } = contact.changes;
    return {
      username,
      ...(displayName && { displayName }),
      ...(email && { email }),
      ...(phone && { phone }),
      role: this.role(),
      sections: this.sections(),
      access:
        this.access() === 'invite'
          ? { mode: 'invite' }
          : { mode: 'password', password: this.password() },
    };
  }

  protected save(event: Event): void {
    event.preventDefault();
    if (this.saving()) return;
    const request = this.build();
    if ('message' in request) {
      this.invalid.set(request.field);
      this.error.set(request.message);
      return;
    }
    this.invalid.set(null);
    this.error.set('');
    this.saving.set(true);
    this.api.createUser(request).subscribe({
      next: ({ user, invite }) => {
        this.saving.set(false);
        this.created.set({
          user,
          ...(invite && { invite }),
          ...(request.access.mode === 'password' && { password: request.access.password }),
        });
        this.created$.emit(user);
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.invalid.set(takenField(error));
        this.error.set(apiErrorMessage(error, 'No se pudo crear el usuario.'));
      },
    });
  }
}
