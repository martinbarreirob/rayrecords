import { Component, computed, inject, input, signal } from '@angular/core';
import { IMPERSONATION_MINUTES, type AdminUserDetail } from '@rayrecords/shared';
import { DialogModule } from 'primeng/dialog';
import { AuthStore } from '../../core/auth/auth.store';
import { Icon } from '../../core/ui/icon';
import { shownName } from '../../core/user-name';
import { Pending } from './pending';
import { impersonationReason } from './users-logic';

/**
 * «Ver como este usuario» in the header of the user page: a dialog explains what it does and lets the
 * admin allow changes (read-only otherwise); then the app opens again as that user, with a strip on
 * top to come back. Disabled, with the reason as its title, for oneself, admins and disabled
 * accounts.
 */
@Component({
  selector: 'app-impersonate-action',
  imports: [DialogModule, Icon],
  styles: `
    @use '../../core/ui/breakpoints' as bp;
    @use '../../core/ui/surface';

    /* The dialog opens in the body: its empty element takes no room beside the button. */
    :host,
    p-dialog {
      display: contents;
    }

    .body {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }

    .body p {
      margin: 0;
    }

    .points {
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
      margin: 0;
      padding-left: var(--space-4);
      color: var(--muted);
    }

    .allow {
      @include surface.inset;

      display: flex;
      align-items: flex-start;
      gap: var(--space-3);
      cursor: pointer;
    }

    .allow-text {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .allow-hint {
      color: var(--muted);
      font-size: var(--text-sm);
    }

    .foot {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: var(--space-2);
    }

    @include bp.below(tablet) {
      .impersonate,
      .foot .btn {
        flex: 1 1 auto;
      }
    }
  `,
  template: `
    <button
      type="button"
      class="btn primary impersonate"
      [disabled]="!!reason()"
      [attr.title]="reason()"
      (click)="open()"
    >
      <app-icon name="eye" />
      Ver como este usuario
    </button>

    <p-dialog
      header="Ver como este usuario"
      [visible]="isOpen()"
      (visibleChange)="$event || close()"
      [modal]="true"
      [draggable]="false"
      [style]="{ width: 'min(480px, 94vw)' }"
      [breakpoints]="{ '767px': '100vw' }"
      appendTo="body"
      styleClass="impersonate-dialog"
    >
      <div class="body">
        <p>
          Verás la app exactamente como la ve <strong>{{ name() }}</strong
          >: sus datos, sus servicios y sus pantallas.
        </p>
        <ul class="points">
          <li>Termina sola a los {{ minutes }} minutos, o cuando pulses «Volver a mi cuenta».</li>
          <li>No podrás entrar en la administración ni cambiar su contraseña o sus sesiones.</li>
          <li>Queda registrado en la actividad: el inicio, el final y cada cambio.</li>
        </ul>
        <label class="allow">
          <input
            type="checkbox"
            class="allow-writes"
            [checked]="allowWrites()"
            (change)="allowWrites.set($any($event.target).checked)"
          />
          <span class="allow-text">
            <span>Permitir cambios en sus datos</span>
            <span class="allow-hint"
              >Sin marcar, solo puedes mirar: cualquier cambio se rechaza.</span
            >
          </span>
        </label>
        @if (pending.error(); as message) {
          <p class="alert" role="alert">{{ message }}</p>
        }
      </div>
      <ng-template #footer>
        <div class="foot">
          <button type="button" class="btn" (click)="close()">Cancelar</button>
          <button
            type="button"
            class="btn primary confirm-impersonate"
            [disabled]="pending.busy()"
            (click)="start()"
          >
            <app-icon name="eye" />
            Entrar como {{ name() }}
          </button>
        </div>
      </ng-template>
    </p-dialog>
  `,
})
export class ImpersonateAction {
  private readonly auth = inject(AuthStore);

  readonly user = input.required<AdminUserDetail>();

  protected readonly minutes = IMPERSONATION_MINUTES;
  protected readonly pending = new Pending();
  protected readonly isOpen = signal(false);
  protected readonly allowWrites = signal(false);
  protected readonly name = computed(() => shownName(this.user()));
  protected readonly reason = computed(() =>
    impersonationReason(this.user(), this.auth.user()?.id ?? ''),
  );

  protected open(): void {
    this.allowWrites.set(false);
    this.pending.error.set('');
    this.isOpen.set(true);
  }

  protected close(): void {
    this.isOpen.set(false);
  }

  /** The app then opens again from scratch as the user (see `AuthStore.startImpersonation`). */
  protected start(): void {
    this.pending.run(
      this.auth.startImpersonation(this.user().id, this.allowWrites()),
      'No se pudo entrar como este usuario.',
      () => undefined,
    );
  }
}
