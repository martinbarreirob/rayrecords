import { Component, computed, inject, input, output, signal } from '@angular/core';
import {
  CATEGORY_COLOR_PAIRS,
  OBSTACLE_KINDS,
  TABLE_SHAPES,
  chairsInUse,
  type ObstacleKind,
  type Table,
  type TableShape,
} from '@rayrecords/shared';
import { FormsModule } from '@angular/forms';
import { SelectModule } from 'primeng/select';
import { Icon } from '../../core/ui/icon';
import { OBSTACLE_LABELS } from './plan-canvas-logic';
import { PlanEditorStore } from './plan-editor.store';

const SHAPE_LABELS: Record<TableShape, string> = {
  round: 'Redonda',
  square: 'Cuadrada',
  rect: 'Rectangular',
};

/** A number typed in a field, or `fallback` when it is not one. */
export function parseNumber(value: string, fallback: number): number {
  const n = Number(String(value).replace(',', '.'));
  return Number.isFinite(n) ? n : fallback;
}

/**
 * The fields of the editor. With `section` «selection» (the popover next to what is selected) it
 * shows a header with the title and the quick actions (rotate, duplicate, delete, close) and then
 * the essentials of a table (shape, label, chairs, zone) with «Más opciones» for the rest (size,
 * turn, covers, priority, joinable, movable, accessible, VIP), the fields of an obstacle or a
 * zone, or what a group can do. With `section` «room» it shows the room (name, size, chairs in
 * stock) and its figures. Fields commit on change; each change is one undo step (typing in one
 * field merges into one).
 */
@Component({
  selector: 'app-plan-properties',
  imports: [FormsModule, Icon, SelectModule],
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }

    .head {
      display: flex;
      align-items: center;
    }

    h2 {
      flex: 1 1 auto;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: var(--space-3);
    }

    .grid .wide {
      grid-column: 1 / -1;
    }

    .more-toggle {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
      align-self: flex-start;
    }

    .more {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
      padding-top: var(--space-4);
      border-top: 1px solid var(--line);
    }

    .checks {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: var(--space-3) var(--space-2);
    }

    .checks label {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      font-size: var(--text-sm);
      line-height: 16px;
    }

    .swatches {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }

    /* The palest ones need an edge to be seen on the panel. */
    .swatch {
      width: 28px;
      height: 28px;
      border: 1px solid var(--line-strong);
      border-radius: 50%;
      cursor: pointer;
    }

    .swatch[aria-pressed='true'] {
      outline: 2px solid var(--accent-text);
      outline-offset: 2px;
    }

    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }

    .muted {
      font-size: var(--text-sm);
    }
  `,
  template: `
    @let plan = store.plan();
    @if (plan) {
      @if (section() === 'room') {
        <div class="grid field-rows">
          <div class="field wide">
            <label for="r-name">Nombre del plano</label>
            <input
              id="r-name"
              class="input"
              maxlength="60"
              [value]="plan.name"
              (change)="store.updateRoom({ name: $any($event.target).value.trim() || plan.name })"
            />
          </div>
          <div class="field">
            <label for="r-width">Ancho (m)</label>
            <input
              id="r-width"
              class="input"
              type="number"
              step="0.5"
              min="3"
              max="100"
              [value]="plan.widthM"
              (change)="store.updateRoom({ widthM: room($event, plan.widthM) })"
            />
          </div>
          <div class="field">
            <label for="r-depth">Fondo (m)</label>
            <input
              id="r-depth"
              class="input"
              type="number"
              step="0.5"
              min="3"
              max="100"
              [value]="plan.depthM"
              (change)="store.updateRoom({ depthM: room($event, plan.depthM) })"
            />
          </div>
          <div class="field wide">
            <label for="r-chairs">Sillas disponibles (0 = sin límite)</label>
            <input
              id="r-chairs"
              class="input"
              type="number"
              step="1"
              min="0"
              max="2000"
              [value]="plan.chairsInventory"
              (change)="store.updateRoom({ chairsInventory: chairs($event, plan.chairsInventory) })"
            />
          </div>
        </div>
        <p class="muted">
          {{ plan.tables.length }} mesas · {{ seats() }} plazas · {{ chairsUsed() }} sillas en uso ·
          {{ area() }} m²
        </p>
      } @else if (store.selection().length > 0) {
        <div class="head">
          <h2 id="plan-pop-title">{{ title() }}</h2>
          @if (rotatable()) {
            <button
              type="button"
              class="btn ghost sm icon"
              title="Girar 15° (R)"
              aria-label="Girar"
              (click)="store.rotateSelection(15)"
            >
              <app-icon name="rotate-clockwise" />
            </button>
          }
          <button
            type="button"
            class="btn ghost sm icon"
            title="Duplicar (Ctrl+D)"
            aria-label="Duplicar"
            (click)="store.duplicateSelection()"
          >
            <app-icon name="copy" />
          </button>
          <button
            type="button"
            class="btn ghost sm icon danger"
            title="Eliminar (Supr)"
            aria-label="Eliminar"
            (click)="store.deleteSelection()"
          >
            <app-icon name="trash" />
          </button>
          <button
            type="button"
            class="btn ghost sm icon"
            title="Cerrar (Esc)"
            aria-label="Cerrar"
            (click)="closed.emit()"
          >
            <app-icon name="x" />
          </button>
        </div>

        @if (table(); as t) {
          <div class="segmented fill" role="group" aria-label="Forma">
            @for (option of shapeOptions; track option.value) {
              <button
                type="button"
                [attr.aria-pressed]="t.shape === option.value"
                (click)="setTable(t, { shape: option.value })"
              >
                {{ option.label }}
              </button>
            }
          </div>
          <div class="grid field-rows">
            <div class="field">
              <label for="p-label">Etiqueta</label>
              <input
                id="p-label"
                class="input"
                maxlength="8"
                [value]="t.label"
                (change)="setTable(t, { label: $any($event.target).value.trim() || t.label })"
              />
            </div>
            <div class="field">
              <label for="p-seats">Sillas</label>
              <input
                id="p-seats"
                class="input"
                type="number"
                step="1"
                min="1"
                max="20"
                [value]="t.seats"
                (change)="setTable(t, { seats: num($event, t.seats) })"
              />
            </div>
            <div class="field wide">
              <label id="p-zone">Zona</label>
              <p-select
                [options]="zoneOptions()"
                optionLabel="label"
                optionValue="value"
                [ngModel]="t.zoneId ?? ''"
                (ngModelChange)="setTable(t, { zoneId: $event || null })"
                ariaLabelledBy="p-zone"
                appendTo="body"
                styleClass="w-full"
              />
            </div>
          </div>
          <button
            type="button"
            class="link more-toggle"
            aria-controls="p-more"
            [attr.aria-expanded]="more()"
            (click)="more.set(!more())"
          >
            <app-icon [name]="more() ? 'chevron-up' : 'chevron-down'" />
            {{ more() ? 'Menos opciones' : 'Más opciones' }}
          </button>
          @if (more()) {
            <div id="p-more" class="more">
              <div class="grid field-rows">
                <div class="field">
                  <label for="p-width">{{ t.shape === 'round' ? 'Diámetro' : 'Ancho' }} (m)</label>
                  <input
                    id="p-width"
                    class="input"
                    type="number"
                    step="0.05"
                    min="0.3"
                    max="6"
                    [value]="t.widthM"
                    (change)="setTable(t, { widthM: num($event, t.widthM) })"
                  />
                </div>
                <div class="field">
                  <label for="p-depth">Fondo (m)</label>
                  <input
                    id="p-depth"
                    class="input"
                    type="number"
                    step="0.05"
                    min="0.3"
                    max="6"
                    [value]="t.depthM"
                    [disabled]="t.shape !== 'rect'"
                    (change)="setTable(t, { depthM: num($event, t.depthM) })"
                  />
                </div>
                <div class="field">
                  <label for="p-min">Mín. comensales</label>
                  <input
                    id="p-min"
                    class="input"
                    type="number"
                    step="1"
                    min="1"
                    max="20"
                    [value]="t.minCovers"
                    (change)="setTable(t, { minCovers: num($event, t.minCovers) })"
                  />
                </div>
                <div class="field">
                  <label for="p-max">Máx. comensales</label>
                  <input
                    id="p-max"
                    class="input"
                    type="number"
                    step="1"
                    min="1"
                    max="20"
                    [value]="t.maxCovers"
                    (change)="setTable(t, { maxCovers: num($event, t.maxCovers) })"
                  />
                </div>
                <div class="field">
                  <label for="p-rot">Giro (°)</label>
                  <input
                    id="p-rot"
                    class="input"
                    type="number"
                    step="15"
                    [value]="t.rotation"
                    [disabled]="t.shape === 'round'"
                    (change)="setTable(t, { rotation: num($event, t.rotation) })"
                  />
                </div>
                <div class="field">
                  <label for="p-priority">Prioridad (0–9)</label>
                  <input
                    id="p-priority"
                    class="input"
                    type="number"
                    step="1"
                    min="0"
                    max="9"
                    [value]="t.priority"
                    (change)="setTable(t, { priority: num($event, t.priority) })"
                  />
                </div>
              </div>
              <div class="checks">
                <label
                  ><input
                    type="checkbox"
                    [checked]="t.joinable"
                    (change)="setTable(t, { joinable: $any($event.target).checked })"
                  />
                  Se puede juntar</label
                >
                <label
                  ><input
                    type="checkbox"
                    [checked]="t.movable"
                    (change)="setTable(t, { movable: $any($event.target).checked })"
                  />
                  Se puede mover</label
                >
                <label
                  ><input
                    type="checkbox"
                    [checked]="t.accessible"
                    (change)="setTable(t, { accessible: $any($event.target).checked })"
                  />
                  Accesible</label
                >
                <label
                  ><input
                    type="checkbox"
                    [checked]="t.vip"
                    (change)="setTable(t, { vip: $any($event.target).checked })"
                  />
                  VIP</label
                >
              </div>
              <p class="muted">
                {{ standing(t) }} sillas a la vista{{
                  standing(t) < t.seats ? ' (las demás quedan bajo la mesa vecina)' : ''
                }}. Las mesas con más prioridad se ofrecen antes.
              </p>
            </div>
          }
        } @else if (obstacle(); as o) {
          <div class="grid field-rows">
            <div class="field wide">
              <label id="o-kind">Tipo</label>
              <p-select
                [options]="kindOptions"
                optionLabel="label"
                optionValue="value"
                [ngModel]="o.kind"
                (ngModelChange)="store.updateObstacle(o.id, { kind: $event })"
                ariaLabelledBy="o-kind"
                appendTo="body"
                styleClass="w-full"
              />
            </div>
            <div class="field">
              <label for="o-x">X (m)</label>
              <input
                id="o-x"
                class="input"
                type="number"
                step="0.05"
                [value]="o.rect.x"
                (change)="
                  store.updateObstacle(o.id, { rect: { ...o.rect, x: num($event, o.rect.x) } })
                "
              />
            </div>
            <div class="field">
              <label for="o-y">Y (m)</label>
              <input
                id="o-y"
                class="input"
                type="number"
                step="0.05"
                [value]="o.rect.y"
                (change)="
                  store.updateObstacle(o.id, { rect: { ...o.rect, y: num($event, o.rect.y) } })
                "
              />
            </div>
            <div class="field">
              <label for="o-w">Ancho (m)</label>
              <input
                id="o-w"
                class="input"
                type="number"
                step="0.05"
                min="0.1"
                [value]="o.rect.w"
                (change)="
                  store.updateObstacle(o.id, { rect: { ...o.rect, w: positive($event, o.rect.w) } })
                "
              />
            </div>
            <div class="field">
              <label for="o-h">Fondo (m)</label>
              <input
                id="o-h"
                class="input"
                type="number"
                step="0.05"
                min="0.1"
                [value]="o.rect.h"
                (change)="
                  store.updateObstacle(o.id, { rect: { ...o.rect, h: positive($event, o.rect.h) } })
                "
              />
            </div>
            <div class="field">
              <label for="o-rot">Giro (°)</label>
              <input
                id="o-rot"
                class="input"
                type="number"
                step="15"
                [value]="o.rotation"
                (change)="store.updateObstacle(o.id, { rotation: num($event, o.rotation) })"
              />
            </div>
          </div>
        } @else if (zone(); as z) {
          <div class="grid field-rows">
            <div class="field wide">
              <label for="z-name">Nombre</label>
              <input
                id="z-name"
                class="input"
                maxlength="40"
                [value]="z.name"
                (change)="
                  store.updateZone(z.id, { name: $any($event.target).value.trim() || z.name })
                "
              />
            </div>
            <div class="field">
              <label for="z-x">X (m)</label>
              <input
                id="z-x"
                class="input"
                type="number"
                step="0.05"
                [value]="z.rect.x"
                (change)="store.updateZone(z.id, { rect: { ...z.rect, x: num($event, z.rect.x) } })"
              />
            </div>
            <div class="field">
              <label for="z-y">Y (m)</label>
              <input
                id="z-y"
                class="input"
                type="number"
                step="0.05"
                [value]="z.rect.y"
                (change)="store.updateZone(z.id, { rect: { ...z.rect, y: num($event, z.rect.y) } })"
              />
            </div>
            <div class="field">
              <label for="z-w">Ancho (m)</label>
              <input
                id="z-w"
                class="input"
                type="number"
                step="0.05"
                min="0.1"
                [value]="z.rect.w"
                (change)="
                  store.updateZone(z.id, { rect: { ...z.rect, w: positive($event, z.rect.w) } })
                "
              />
            </div>
            <div class="field">
              <label for="z-h">Fondo (m)</label>
              <input
                id="z-h"
                class="input"
                type="number"
                step="0.05"
                min="0.1"
                [value]="z.rect.h"
                (change)="
                  store.updateZone(z.id, { rect: { ...z.rect, h: positive($event, z.rect.h) } })
                "
              />
            </div>
          </div>
          <div class="field">
            <span id="z-color">Color</span>
            <div class="swatches" role="group" aria-labelledby="z-color">
              @for (pair of colors; track pair.color) {
                <button
                  type="button"
                  class="swatch"
                  [style.background]="pair.color"
                  [attr.aria-pressed]="pair.color === z.color"
                  [attr.aria-label]="'Color ' + pair.color"
                  (click)="store.updateZone(z.id, { color: pair.color })"
                ></button>
              }
            </div>
          </div>
        } @else {
          @if (canCombine()) {
            <div class="actions">
              <button type="button" class="btn sm" (click)="store.addComboFromSelection()">
                <app-icon name="link" /> Crear combinación
              </button>
            </div>
          }
          <p class="muted">
            Arrastra cualquiera para mover el grupo; las flechas lo desplazan 5 cm (con Mayús, 50
            cm).
          </p>
        }
      }
    }
  `,
})
export class PlanProperties {
  protected readonly store = inject(PlanEditorStore);
  /** What it edits: the selection (the popover) or the room (the «Sala» sheet). */
  readonly section = input<'selection' | 'room'>('selection');
  /** The close button of the popover. */
  readonly closed = output<void>();
  /** «Más opciones» stays open from one table to the next once opened. */
  protected readonly more = signal(false);
  protected readonly shapeOptions = TABLE_SHAPES.map((value) => ({
    value,
    label: SHAPE_LABELS[value],
  }));
  protected readonly kindOptions = OBSTACLE_KINDS.map((value: ObstacleKind) => ({
    value,
    label: OBSTACLE_LABELS[value],
  }));
  protected readonly zoneOptions = computed(() => [
    { value: '', label: 'Sin zona' },
    ...(this.store.plan()?.zones ?? []).map((z) => ({ value: z.id, label: z.name })),
  ]);
  protected readonly area = computed(() => {
    const plan = this.store.plan();
    return plan ? (Math.round(plan.widthM * plan.depthM * 10) / 10).toLocaleString('es-ES') : '0';
  });
  protected readonly colors = CATEGORY_COLOR_PAIRS.slice(2);

  private readonly single = computed(() => {
    const selection = this.store.selection();
    return selection.length === 1 ? selection[0]! : null;
  });
  protected readonly table = computed(() => {
    const id = this.single();
    return id ? (this.store.plan()?.tables.find((t) => t.id === id) ?? null) : null;
  });
  protected readonly obstacle = computed(() => {
    const id = this.single();
    return id ? (this.store.plan()?.obstacles.find((o) => o.id === id) ?? null) : null;
  });
  protected readonly zone = computed(() => {
    const id = this.single();
    return id ? (this.store.plan()?.zones.find((z) => z.id === id) ?? null) : null;
  });
  protected readonly canCombine = computed(() => {
    const n = this.store.selectedTables().length;
    return n >= 2 && n <= 4;
  });
  protected readonly title = computed(() => {
    const t = this.table();
    if (t) return `Mesa ${t.label}`;
    const o = this.obstacle();
    if (o) return OBSTACLE_LABELS[o.kind];
    const z = this.zone();
    if (z) return `Zona ${z.name}`;
    return `${this.store.selection().length} elementos`;
  });
  /** A round table and a zone do not turn; a group turns what can. */
  protected readonly rotatable = computed(() => {
    const t = this.table();
    if (t) return t.shape !== 'round';
    if (this.zone()) return false;
    return true;
  });
  protected readonly seats = computed(() =>
    (this.store.plan()?.tables ?? []).reduce((sum, t) => sum + t.seats, 0),
  );
  protected readonly chairsUsed = computed(() => {
    const plan = this.store.plan();
    if (!plan) return 0;
    return chairsInUse(plan, this.store.settings());
  });

  protected standing(t: Table): number {
    return t.seats - (this.store.blocked().get(t.id)?.size ?? 0);
  }

  protected setTable(t: Table, patch: Partial<Table>): void {
    this.store.updateTable(t.id, patch);
  }

  protected num(event: Event, fallback: number): number {
    return parseNumber((event.target as HTMLInputElement).value, fallback);
  }

  protected positive(event: Event, fallback: number): number {
    return Math.max(0.1, this.num(event, fallback));
  }

  protected room(event: Event, fallback: number): number {
    return Math.min(100, Math.max(3, this.num(event, fallback)));
  }

  protected chairs(event: Event, fallback: number): number {
    return Math.min(2000, Math.max(0, Math.round(this.num(event, fallback))));
  }
}
