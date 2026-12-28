import { Component, computed, effect, input, output, signal } from '@angular/core';
import type { GenerateLayoutResult, InventoryItem } from '@rayrecords/shared';
import { DialogModule } from 'primeng/dialog';
import { TABLE_PRESETS } from './plan-canvas-logic';

/** The inventory the dialog starts with for an empty room: nothing; with tables, what is there. */
export function inventoryFromCounts(counts: Readonly<Record<string, number>>): InventoryItem[] {
  return TABLE_PRESETS.flatMap((preset) => {
    const count = Math.max(0, Math.floor(counts[preset.id] ?? 0));
    return count > 0
      ? [
          {
            shape: preset.shape,
            widthM: preset.widthM,
            depthM: preset.depthM,
            seats: preset.seats,
            count,
          },
        ]
      : [];
  });
}

/** How many tables of each preset a plan has (same shape, size and seats). */
export function countsFromTables(
  tables: readonly { shape: string; widthM: number; depthM: number; seats: number }[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const t of tables) {
    const preset = TABLE_PRESETS.find(
      (p) =>
        p.shape === t.shape &&
        Math.abs(p.widthM - t.widthM) < 0.01 &&
        Math.abs(p.depthM - t.depthM) < 0.01 &&
        p.seats === t.seats,
    );
    if (preset) counts[preset.id] = (counts[preset.id] ?? 0) + 1;
  }
  return counts;
}

/**
 * «Distribuir automáticamente»: how many tables of each kind the restaurant has, and the generator
 * places them in rows keeping the aisles and wall clearances (`generateLayout`). The page applies
 * the result (one undo step) and the dialog then says what did not fit.
 */
@Component({
  selector: 'app-plan-generate-dialog',
  imports: [DialogModule],
  styles: `
    .rows {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 6rem;
      gap: 6px var(--space-3);
      align-items: center;
      margin: var(--space-4) 0;
    }

    .rows input {
      text-align: right;
    }

    .result {
      margin-top: var(--space-3);
    }

    .result ul {
      margin: var(--space-2) 0 0;
      padding-left: var(--space-4);
    }
  `,
  template: `
    <p-dialog
      header="Distribuir automáticamente"
      [visible]="open()"
      (visibleChange)="$event || closed.emit()"
      [modal]="true"
      [draggable]="false"
      [dismissableMask]="true"
      [style]="{ width: 'min(480px, 94vw)' }"
    >
      <p class="muted">
        Indica cuántas mesas de cada tipo tienes. Se colocan en filas desde la esquina superior
        izquierda, respetando pasillos de {{ aisle() }} m y la separación de las paredes. Las mesas
        actuales se sustituyen (puedes deshacerlo).
      </p>
      <div class="rows" role="group" aria-label="Inventario de mesas">
        @for (preset of presets; track preset.id) {
          <label [for]="'gen-' + preset.id"
            >{{ preset.label }} ({{ preset.widthM }} × {{ preset.depthM }} m)</label
          >
          <input
            class="input"
            type="number"
            min="0"
            max="99"
            step="1"
            inputmode="numeric"
            [id]="'gen-' + preset.id"
            [value]="counts()[preset.id] ?? 0"
            (change)="setCount(preset.id, $any($event.target).value)"
          />
        }
      </div>
      <p class="muted">
        {{ totalTables() }} mesas, {{ totalSeats() }} sillas{{
          chairsInventory() > 0 ? ' de ' + chairsInventory() + ' disponibles' : ''
        }}.
      </p>
      @if (result(); as r) {
        <div
          class="result alert"
          [class.success]="r.notPlaced.length === 0"
          [class.warning]="r.notPlaced.length > 0"
          role="status"
        >
          Colocadas {{ r.placed }} mesas ({{ r.chairsUsed }} sillas).
          @if (r.notPlaced.length > 0) {
            No caben:
            <ul>
              @for (item of r.notPlaced; track item) {
                <li>{{ item.count }} × {{ item.seats }} plazas: {{ item.reason }}</li>
              }
            </ul>
          }
        </div>
      }
      <ng-template #footer>
        <div class="dialog-foot">
          <button type="button" class="btn" (click)="closed.emit()">
            {{ result() ? 'Cerrar' : 'Cancelar' }}
          </button>
          <button
            type="button"
            class="btn primary"
            [disabled]="totalTables() === 0"
            (click)="run()"
          >
            Distribuir
          </button>
        </div>
      </ng-template>
    </p-dialog>
  `,
})
export class PlanGenerateDialog {
  readonly open = input(false);
  /** Counts to start from (the tables the plan has). */
  readonly initialCounts = input<Readonly<Record<string, number>>>({});
  readonly chairsInventory = input(0);
  readonly aisle = input(0.75);
  /** What the last run reported (the page sets it after applying). */
  readonly result = input<GenerateLayoutResult | null>(null);
  readonly generate = output<InventoryItem[]>();
  readonly closed = output<void>();

  protected readonly presets = TABLE_PRESETS;
  protected readonly counts = signal<Record<string, number>>({});
  protected readonly totalTables = computed(() =>
    Object.values(this.counts()).reduce((sum, n) => sum + n, 0),
  );
  protected readonly totalSeats = computed(() =>
    TABLE_PRESETS.reduce((sum, p) => sum + p.seats * (this.counts()[p.id] ?? 0), 0),
  );

  constructor() {
    effect(() => {
      if (this.open()) this.counts.set({ ...this.initialCounts() });
    });
  }

  protected setCount(id: string, value: string): void {
    const n = Math.min(99, Math.max(0, Math.floor(Number(value) || 0)));
    this.counts.update((counts) => ({ ...counts, [id]: n }));
  }

  protected run(): void {
    this.generate.emit(inventoryFromCounts(this.counts()));
  }
}
