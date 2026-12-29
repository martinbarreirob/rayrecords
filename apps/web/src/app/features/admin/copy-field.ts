import { Component, input, signal } from '@angular/core';
import { COPY_FAILED, copyText } from '../../core/text-export';
import { Icon } from '../../core/ui/icon';

/**
 * A value to hand over (a password link, a temporary password) in a read-only box with a «Copiar»
 * button next to it. The box selects itself on focus, so it can also be copied by hand.
 */
@Component({
  selector: 'app-copy-field',
  imports: [Icon],
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
    }

    .label {
      color: var(--muted);
      font-size: var(--text-sm);
    }

    .row {
      display: flex;
      flex-wrap: nowrap;
      gap: var(--space-2);
    }

    .input {
      flex: 1 1 auto;
      min-width: 0;
      font-variant-numeric: tabular-nums;
    }

    .state {
      color: var(--success);
      font-size: var(--text-sm);
    }

    .state.failed {
      color: var(--danger);
    }

    @media (width <= 767px) {
      .row {
        flex-direction: column;
      }
    }
  `,
  template: `
    <label class="label" [attr.for]="inputId()">{{ label() }}</label>
    <div class="row">
      <input class="input" readonly [id]="inputId()" [value]="value()" (focus)="select($event)" />
      <button type="button" class="btn copy" (click)="copy()">
        <app-icon name="copy" />
        Copiar
      </button>
    </div>
    <span class="state" [class.failed]="state() === 'failed'" role="status">
      @switch (state()) {
        @case ('copied') {
          Copiado al portapapeles.
        }
        @case ('failed') {
          {{ failedText }}
        }
      }
    </span>
  `,
})
export class CopyField {
  readonly value = input.required<string>();
  readonly label = input.required<string>();
  readonly inputId = input.required<string>();

  protected readonly state = signal<'idle' | 'copied' | 'failed'>('idle');
  protected readonly failedText = COPY_FAILED;

  protected select(event: Event): void {
    (event.target as HTMLInputElement).select();
  }

  protected async copy(): Promise<void> {
    this.state.set((await copyText(this.value())) ? 'copied' : 'failed');
  }
}
