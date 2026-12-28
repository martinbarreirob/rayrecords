import { Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  INTERNAL_NOTES_MAX_LENGTH,
  type AdminUpdateUser,
  type AdminUserDetail,
} from '@rayrecords/shared';
import { ConfirmationService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { ApiClient } from '../../core/api/api-client';
import { AuthStore } from '../../core/auth/auth.store';
import { formatDateTime } from '../../core/format';
import { NoticeService } from '../../core/ui/notice.service';
import { shownName } from '../../core/user-name';
import { CardEdit, CardRead, EditCard } from './edit-card';
import { Pending } from './pending';
import { protectedReason } from './users-logic';
import { dangerQuestion } from '../../core/ui/confirmations';

/**
 * The Acceso tab of the user page: «Estado de la cuenta» (the active switch, which asks before
 * disabling; whether a password change is forced) and the admin's «Notas internas».
 */
@Component({
  selector: 'app-user-access-tab',
  imports: [FormsModule, ConfirmDialogModule, ToggleSwitchModule, EditCard, CardRead, CardEdit],
  providers: [ConfirmationService],
  styleUrl: './user-tab.scss',
  styles: `
    .state {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
    }

    .notes-text {
      margin: 0;
      white-space: pre-line;
      overflow-wrap: anywhere;
    }

    .switch {
      display: inline-flex;
      align-items: center;
      gap: var(--space-3);
      cursor: pointer;
    }
  `,
  template: `
    <div class="two">
      <section class="card" aria-labelledby="user-status">
        <h2 id="user-status">Estado de la cuenta</h2>
        <dl class="fields">
          <div>
            <dt>Estado</dt>
            <dd class="state">
              <span
                class="state-dot"
                [class]="user().status === 'disabled' ? 'danger' : 'success'"
              ></span>
              {{ user().status === 'active' ? 'Activa' : 'Desactivada' }}
            </dd>
          </div>
          <div>
            <dt>Cambio de contraseña obligatorio</dt>
            <dd class="must-change">
              {{ user().mustChangePassword ? 'Sí, al entrar' : 'No' }}
            </dd>
          </div>
          <div class="wide">
            <dt>Alta</dt>
            <dd>
              {{ when(user().createdAt) }}
              @if (user().createdBy?.username; as by) {
                <span class="muted">por {{ by }}</span>
              }
            </dd>
          </div>
        </dl>
        <p class="hint">
          El cambio obligatorio se activa al asignar una contraseña temporal (Seguridad) y se quita
          cuando la persona elige la suya.
        </p>
        <label class="switch">
          <p-toggleswitch
            inputId="user-active"
            [ngModel]="active()"
            [ngModelOptions]="{ standalone: true }"
            [disabled]="status.busy() || (user().status === 'active' && !!guard())"
            (onChange)="setActive($event.checked)"
          />
          <span>Cuenta activa</span>
        </label>
        @if (user().status === 'active' && guard(); as reason) {
          <p class="hint disable-reason">No se puede desactivar. {{ reason }}</p>
        } @else if (user().status === 'disabled') {
          <p class="hint">Una cuenta desactivada no puede entrar; sus datos se conservan.</p>
        } @else {
          <p class="hint">Al desactivarla se pide confirmación; sus datos se conservan.</p>
        }
        @if (status.error(); as message) {
          <p class="alert" role="alert">{{ message }}</p>
        }
      </section>

      <app-edit-card
        #notesCard
        heading="Notas internas"
        cardId="user-notes"
        name="notes"
        focus="#user-notes-text"
        [canSave]="!notesSave.busy() && notesDirty()"
        [error]="notesSave.error()"
        (opened)="openNotes()"
        (saved)="saveNotes(notesCard)"
      >
        <ng-template cardEdit>
          <label class="float-field">
            <textarea
              id="user-notes-text"
              class="textarea"
              name="notes"
              rows="4"
              placeholder="Por ejemplo: encargada de la tienda de la calle Mayor"
              [attr.maxlength]="notesMax"
              [ngModel]="notes()"
              [ngModelOptions]="{ standalone: true }"
              (ngModelChange)="notes.set($event ?? '')"
            ></textarea>
            <span class="float-label">Notas (solo las ven los administradores)</span>
          </label>
        </ng-template>
        <ng-template cardRead>
          @if (user().notes) {
            <p class="notes-text">{{ user().notes }}</p>
          } @else {
            <p class="hint">Sin notas. Solo las ven los administradores.</p>
          }
        </ng-template>
      </app-edit-card>
    </div>

    <p-confirmdialog />
  `,
})
export class UserAccessTab {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthStore);
  private readonly notices = inject(NoticeService);
  private readonly confirmation = inject(ConfirmationService);

  readonly user = input.required<AdminUserDetail>();
  /** The user as the server has it after a saved change. */
  readonly changed = output<AdminUserDetail>();

  protected readonly when = formatDateTime;
  protected readonly notesMax = INTERNAL_NOTES_MAX_LENGTH;

  protected readonly status = new Pending();
  protected readonly notesSave = new Pending();

  /** What the switch shows: it follows the user, and goes back if a deactivation is cancelled. */
  protected readonly active = linkedSignal(() => this.user().status === 'active');
  protected readonly notes = signal('');
  protected readonly notesDirty = computed(() => this.notes().trim() !== (this.user().notes ?? ''));

  /** Why this account cannot be disabled, or `null`. */
  protected readonly guard = computed(() =>
    protectedReason(this.user(), this.auth.user()?.id ?? ''),
  );

  protected openNotes(): void {
    this.notes.set(this.user().notes ?? '');
    this.notesSave.error.set('');
  }

  protected saveNotes(card: EditCard): void {
    const notes = this.notes().trim();
    this.save(this.notesSave, { notes: notes || null }, 'Notas guardadas.', () => card.close());
  }

  protected setActive(active: boolean): void {
    this.active.set(active);
    if (active) {
      this.save(this.status, { status: 'active' }, 'Cuenta activada.');
      return;
    }
    // The switch goes back on unless the deactivation is confirmed (and saved).
    this.confirmation.confirm(
      dangerQuestion({
        header: 'Desactivar la cuenta',
        message: `«${shownName(this.user())}» no podrá entrar y se cerrarán sus sesiones. Sus datos se conservan y puedes volver a activarla.`,
        acceptLabel: 'Desactivar',
        accept: () => this.save(this.status, { status: 'disabled' }, 'Cuenta desactivada.'),
        reject: () => this.active.set(true),
      }),
    );
  }

  private save(pending: Pending, changes: AdminUpdateUser, done: string, after?: () => void): void {
    pending.run(
      this.api.updateUser(this.user().id, changes),
      'No se pudo guardar.',
      (updated) => {
        this.changed.emit(updated);
        this.notices.show(done, 'check');
        after?.();
      },
      // The switch shows the stored state again.
      () => this.active.set(this.user().status === 'active'),
    );
  }
}
