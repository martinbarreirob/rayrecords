import { Component, computed, input, output } from '@angular/core';
import { Icon } from '../icon';

/** The pages to offer: `size` of them around the current one, without leaving the ends. */
export function pageWindow(page: number, pages: number, size: number): number[] {
  const count = Math.min(size, pages);
  const start = Math.max(0, Math.min(page - Math.floor(size / 2), pages - count));
  return Array.from({ length: count }, (_, index) => start + index);
}

/** Page numbers in a row, with the arrows to move one page or to the ends. Pages count from 0. */
@Component({
  selector: 'app-pager',
  imports: [Icon],
  host: { role: 'navigation', 'aria-label': 'Páginas' },
  styles: `
    @use '../breakpoints' as bp;

    :host {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-1);
    }

    button {
      display: grid;
      place-items: center;
      width: 40px;
      height: 40px;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: var(--muted);
      font-weight: 500;
      font-variant-numeric: tabular-nums;
      cursor: pointer;

      &:hover:not(:disabled, [aria-current]) {
        background: var(--control);
      }

      &[aria-current] {
        background: var(--accent);
        color: var(--on-accent);
        font-weight: 600;
      }

      &:disabled {
        opacity: 0.4;
        cursor: default;
      }
    }

    app-icon {
      font-size: 18px;
    }

    .flip {
      transform: scaleX(-1);
    }

    @include bp.below(tablet) {
      button {
        width: var(--touch-target);
        height: var(--touch-target);
      }

      .end {
        display: none;
      }
    }
  `,
  template: `
    <button
      type="button"
      class="end"
      aria-label="Primera página"
      [disabled]="page() === 0"
      (click)="pageChange.emit(0)"
    >
      <app-icon name="chevrons-left" />
    </button>
    <button
      type="button"
      aria-label="Página anterior"
      [disabled]="page() === 0"
      (click)="pageChange.emit(page() - 1)"
    >
      <app-icon name="chevron-left" />
    </button>
    @for (number of numbers(); track number) {
      <button
        type="button"
        [attr.aria-label]="'Página ' + (number + 1)"
        [attr.aria-current]="number === page() ? 'page' : null"
        (click)="pageChange.emit(number)"
      >
        {{ number + 1 }}
      </button>
    }
    <button
      type="button"
      aria-label="Página siguiente"
      [disabled]="page() >= pages() - 1"
      (click)="pageChange.emit(page() + 1)"
    >
      <app-icon name="chevron-right" />
    </button>
    <button
      type="button"
      class="end"
      aria-label="Última página"
      [disabled]="page() >= pages() - 1"
      (click)="pageChange.emit(pages() - 1)"
    >
      <app-icon class="flip" name="chevrons-left" />
    </button>
  `,
})
export class Pager {
  readonly page = input.required<number>();
  readonly pages = input.required<number>();
  /** How many page numbers show at once. */
  readonly links = input(5);
  readonly pageChange = output<number>();

  protected readonly numbers = computed(() => pageWindow(this.page(), this.pages(), this.links()));
}
