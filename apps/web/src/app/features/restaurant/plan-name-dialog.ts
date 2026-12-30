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
import { CardModal } from '../../core/ui/card-modal';

/**
 * Asks for the name of a plan: a new one, a copy, a rename, or the layout suggested for a service
 * saved as a plan («Cena sábado»). Emits the trimmed name.
 */
@Component({
  selector: 'app-plan-name-dialog',
  imports: [CardModal, FormsModule],
  styles: `
    form {
      display: grid;
      gap: var(--space-4);
    }
  `,
  template: `
    <app-card-modal
      [heading]="title()"
      [open]="open()"
      [width]="420"
      (shown)="focus()"
      [saveLabel]="action()"
      saveForm="plan-name-form"
      [saveDisabled]="!name().trim() || busy()"
      saveWide
      (closed)="closed.emit()"
    >
      <form class="field-rows" id="plan-name-form" (submit)="$event.preventDefault(); submit()">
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
    </app-card-modal>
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
