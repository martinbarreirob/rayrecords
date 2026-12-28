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
import type { Category, Transaction } from '@rayrecords/shared';
import { DialogModule } from 'primeng/dialog';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorMessage } from '../../core/api/errors';
import { formatCents } from '../../core/format';
import { CategorySelect, type CategoryOption } from '../categories/category-select';
import type { MovementRow } from './movements-logic';
import { NO_CATEGORY } from '../categories/uncategorized';

/** The value of the "Sin categoría" entry: an option needs a value, and `null` means "no choice". */
const NONE = '';

const LONG_DATE = new Intl.DateTimeFormat('es-ES', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

/**
 * One movement: its data as the bank gave it (date, amount, description, account) and the one
 * thing that can be changed, its category. It saves on its own and tells with `saved`.
 */
@Component({
  selector: 'app-movement-dialog',
  imports: [DialogModule, CategorySelect],
  styles: `
    .facts {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: var(--space-4);
      margin: 0 0 var(--space-5);
    }

    .facts div {
      min-width: 0;
    }

    .facts .wide {
      grid-column: 1 / -1;
    }

    dt {
      color: var(--muted);
      font-size: var(--text-sm);
    }

    dd {
      margin: 2px 0 0;
      font-weight: 500;
      overflow-wrap: anywhere;

      /* The date comes in lower case ("miércoles, 9 de diciembre"). */
      &::first-letter {
        text-transform: uppercase;
      }
    }

    .positive {
      color: var(--success);
    }
  `,
  template: `
    <p-dialog
      header="Editar movimiento"
      [visible]="!!movement()"
      (visibleChange)="$event || closed.emit()"
      [modal]="true"
      [draggable]="false"
      [dismissableMask]="!dirty()"
      [style]="{ width: 'min(480px, 94vw)' }"
      [breakpoints]="{ '767px': '100vw' }"
      styleClass="movement-dialog fill-phone"
    >
      @if (movement(); as m) {
        <dl class="facts">
          <div>
            <dt>Fecha</dt>
            <dd>{{ date(m.date) }}</dd>
          </div>
          <div>
            <dt>Importe</dt>
            <dd class="num" [class.positive]="m.amountCents > 0">
              {{ money(m.amountCents) }}
            </dd>
          </div>
          <div class="wide">
            <dt>Descripción</dt>
            <dd>{{ m.description }}</dd>
          </div>
          @if (accountName()) {
            <div class="wide">
              <dt>Cuenta</dt>
              <dd>{{ accountName() }}</dd>
            </div>
          }
        </dl>

        <div class="field">
          <span id="mv-edit-category">Categoría</span>
          <app-category-select
            [options]="options()"
            [value]="draft()"
            (valueChange)="draft.set($event ?? '')"
            ariaLabelledBy="mv-edit-category"
          />
        </div>
      }

      <ng-template #footer>
        <div class="dialog-foot">
          @if (error(); as message) {
            <p class="alert" role="alert">{{ message }}</p>
          }
          <button type="button" class="btn" (click)="closed.emit()">Cancelar</button>
          <button
            type="button"
            class="btn primary"
            [disabled]="saving() || !dirty()"
            (click)="save()"
          >
            {{ saving() ? 'Guardando…' : 'Guardar' }}
          </button>
        </div>
      </ng-template>
    </p-dialog>
  `,
})
export class MovementDialog {
  private readonly api = inject(ApiClient);

  /** Movement to edit; `null` keeps the dialog closed. */
  readonly movement = input<MovementRow | null>(null);
  readonly categories = input.required<Category[]>();
  readonly accountName = input('');

  readonly saved = output<Transaction>();
  readonly closed = output<void>();

  /** The category picked: its key, or `''` for none. */
  protected readonly draft = signal(NONE);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly money = formatCents;

  protected readonly options = computed<CategoryOption[]>(() => [
    { value: NONE, label: NO_CATEGORY, look: null },
    ...this.categories().map((category) => ({
      value: category.key,
      label: category.name,
      look: category,
    })),
  ]);
  protected readonly dirty = computed(() => this.draft() !== (this.movement()?.category ?? NONE));

  constructor() {
    // Each time it opens, the choice starts from what the movement has.
    effect(() => {
      const movement = this.movement();
      untracked(() => {
        this.draft.set(movement?.category ?? NONE);
        this.error.set('');
        this.saving.set(false);
      });
    });
  }

  protected date(day: string): string {
    return LONG_DATE.format(new Date(`${day}T12:00:00`));
  }

  protected save(): void {
    const movement = this.movement();
    if (!movement || this.saving() || !this.dirty()) return;
    this.saving.set(true);
    this.error.set('');
    this.api
      .setCategory(movement.id, { category: this.draft() || null, createRule: false })
      .subscribe({
        next: (updated) => {
          this.saving.set(false);
          this.saved.emit(updated);
        },
        error: (error: unknown) => {
          this.saving.set(false);
          this.error.set(apiErrorMessage(error));
        },
      });
  }
}
