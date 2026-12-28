import {
  Component,
  effect,
  input,
  output,
  signal,
  viewChild,
  type ElementRef,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DialogModule } from 'primeng/dialog';

/**
 * Asks for the name of a plan: a new one, a copy, a rename, or the layout suggested for a service
 * saved as a plan («Cena sábado»). Emits the trimmed name.
 */
@Component({
  selector: 'app-plan-name-dialog',
  imports: [DialogModule, FormsModule],
  styles: `
    form {
      display: grid;
      gap: var(--space-4);
    }
  `,
  template: `
    <p-dialog
      [header]="title()"
      [visible]="open()"
      (visibleChange)="$event || closed.emit()"
      (onShow)="focus()"
      [modal]="true"
      [draggable]="false"
      [dismissableMask]="true"
      [style]="{ width: 'min(420px, 94vw)' }"
    >
      <form id="plan-name-form" (submit)="$event.preventDefault(); submit()">
        @if (hint()) {
          <p class="muted">{{ hint() }}</p>
        }
        <div class="field">
          <label for="plan-name">Nombre</label>
          <input
            #nameInput
            id="plan-name"
            class="input"
            name="name"
            maxlength="60"
            autocomplete="off"
            placeholder="Sala principal"
            [ngModel]="name()"
            (ngModelChange)="name.set($event)"
          />
        </div>
        @if (error()) {
          <p class="alert" role="alert">{{ error() }}</p>
        }
      </form>
      <ng-template #footer>
        <div class="dialog-foot">
          <button type="button" class="btn" (click)="closed.emit()">Cancelar</button>
          <button
            type="submit"
            form="plan-name-form"
            class="btn primary"
            [disabled]="!name().trim() || busy()"
          >
            {{ action() }}
          </button>
        </div>
      </ng-template>
    </p-dialog>
  `,
})
export class PlanNameDialog {
  readonly open = input(false);
  readonly title = input('Nuevo plano');
  readonly action = input('Crear');
  readonly hint = input('');
  readonly initial = input('');
  readonly busy = input(false);
  readonly error = input('');
  readonly confirmed = output<string>();
  readonly closed = output<void>();

  protected readonly name = signal('');
  private readonly input = viewChild<ElementRef<HTMLInputElement>>('nameInput');

  constructor() {
    effect(() => {
      if (this.open()) this.name.set(this.initial());
    });
  }

  protected focus(): void {
    const input = this.input()?.nativeElement;
    input?.focus();
    input?.select();
  }

  protected submit(): void {
    const name = this.name().trim();
    if (name) this.confirmed.emit(name);
  }
}
