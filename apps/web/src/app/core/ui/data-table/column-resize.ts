import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { trackPointerDrag } from '../pointer-drag';
import type { TableColumn, TableModel } from './table-model';

/** How far an arrow key moves the edge of a column. */
const KEY_STEP = 16;

/*
 * The widths of a main table and the edge that changes them. Both are components of their own so
 * that a drag, which writes a width at every move, draws again a few `col` and never the rows.
 */

/** The `colgroup` of the table: a `col` per visible column, and one of `extra` pixels at the end. */
@Component({
  selector: 'colgroup[appColumnWidths]',
  template: `
    @for (width of tracks(); track $index) {
      <col [style.width]="width" />
    }
    @if (extra()) {
      <col [style.width.px]="extra()" />
    }
  `,
})
export class ColumnWidths<Row> {
  readonly table = input.required<TableModel<Row>>({ alias: 'appColumnWidths' });
  readonly extra = input(0);

  protected readonly tracks = computed(() => this.table().tracks(this.extra()));
}

/**
 * The edge of a column, at the right of its header: it is dragged, moved with the arrow keys, and a
 * double click gives the column its automatic width back. The width is bound inside, not on the
 * host, whose bindings belong to the table.
 */
@Component({
  selector: 'app-column-grip',
  styles: `
    /* In the padding of its header; seen when the pointer is on any of them. */
    span {
      position: absolute;
      top: 0;
      right: 0;
      bottom: 0;
      width: 10px;
      cursor: col-resize;
      touch-action: none;
      outline: none;

      &::after {
        content: '';
        position: absolute;
        top: 8px;
        right: 0;
        bottom: 12px;
        width: 1px;
        background: transparent;
      }
    }

    @media (hover: hover) {
      :host-context(thead:hover) span::after {
        background: var(--line-strong);
      }
    }

    :host span:is(:focus-visible, .dragging)::after {
      width: 2px;
      background: var(--accent-text);
    }
  `,
  template: `
    <span
      role="separator"
      tabindex="0"
      aria-orientation="vertical"
      [class.dragging]="dragging()"
      [attr.aria-label]="'Ancho de la columna ' + column().label"
      [attr.aria-valuenow]="width() || column().width"
      [attr.aria-valuemin]="table().least(column())"
      [attr.aria-valuemax]="most() || null"
      (focus)="measure()"
      (pointerdown)="drag($event)"
      (dblclick)="table().resetWidth(column().id)"
      (keydown.arrowleft)="nudge(-1, $event)"
      (keydown.arrowright)="nudge(1, $event)"
    ></span>
  `,
})
export class ColumnGrip<Row> {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);

  readonly table = input.required<TableModel<Row>>();
  readonly column = input.required<TableColumn<Row>>();

  protected readonly dragging = signal(false);
  /** What the column took when it was last looked at, and the most it can: both depend on the window. */
  protected readonly width = signal(0);
  protected readonly most = signal(0);
  private stop?: () => void;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop?.());
  }

  /** The width on screen of every visible column. */
  protected measure(): number[] {
    const table = this.table();
    const columns = table.visible();
    const headers = this.host.closest('tr')?.children;
    const now = columns.map((_, at) => headers?.[at]?.getBoundingClientRect().width ?? 0);
    const index = columns.findIndex(({ id }) => id === this.column().id);
    const spare = columns
      .slice(index + 1)
      .reduce(
        (sum, column, at) => sum + Math.max(0, now[index + 1 + at]! - table.least(column)),
        0,
      );
    this.width.set(Math.round(now[index] ?? 0));
    this.most.set(Math.round((now[index] ?? 0) + spare));
    return now;
  }

  protected nudge(direction: 1 | -1, event: Event): void {
    event.preventDefault();
    this.table().moveEdge(this.column().id, direction * KEY_STEP, this.measure());
    afterNextRender(() => this.measure(), { injector: this.injector });
  }

  /** Follows the pointer; Escape leaves the widths as they were. */
  protected drag(event: PointerEvent): void {
    if (event.button !== 0) return;
    this.stop?.();
    const table = this.table();
    const { id } = this.column();
    const widths = table.widths();
    const now = this.measure();
    let moved = false;
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    this.dragging.set(true);
    this.stop = trackPointerDrag({
      move: ({ clientX }) => {
        moved ||= clientX !== event.clientX;
        // Written down only when the pointer is released.
        if (moved) table.moveEdge(id, clientX - event.clientX, now, false);
      },
      end: (commit) => {
        this.stop = undefined;
        this.dragging.set(false);
        if (moved) table.setWidths(commit ? table.widths() : widths, commit);
      },
    });
  }
}
