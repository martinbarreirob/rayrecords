import {
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { DEFAULT_TIME_ZONE, monthOf, todayIn } from '@rayrecords/shared';
import { periodLabel, type Period } from './movements-logic';
import {
  monthInPeriod,
  periodPresets,
  rangeBetween,
  singleMonthLabel,
  singleMonthPresets,
  wholeYear,
  yearPeriod,
} from './period-logic';
import { Icon } from '../../core/ui/icon';

const MONTH_NAMES = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

/**
 * Custom period picker: shortcuts (this month, 3 or 12 months, a year, all), a whole year in one
 * click, and month ranges that can cross years. First click on a month selects it; the second
 * selects the range up to it.
 */
@Component({
  selector: 'app-period-picker',
  imports: [Icon],
  styleUrl: './period-picker.scss',
  host: {
    '(document:click)': 'onDocumentClick($event)',
    '(keydown.escape)': 'close()',
  },
  template: `
    <button
      type="button"
      class="btn pp-trigger"
      aria-haspopup="dialog"
      [attr.aria-expanded]="open()"
      (click)="toggle()"
    >
      <app-icon name="calendar" />
      <span>{{ label() }}</span>
      <app-icon name="chevron-down" />
    </button>

    @if (open()) {
      <div
        #pop
        class="pp-pop"
        role="dialog"
        [style.left.px]="shift()"
        [attr.aria-label]="single() ? 'Elegir mes' : 'Elegir periodo'"
      >
        <div class="pp-presets">
          @for (preset of presets(); track preset.id) {
            <button type="button" class="chip" (click)="apply(preset.period)">
              {{ preset.label }}
            </button>
          }
        </div>

        <div class="pp-dates">
          <div class="pp-year">
            <button
              type="button"
              class="btn icon ghost"
              aria-label="Año anterior"
              (click)="year.set(year() - 1)"
            >
              <app-icon name="chevron-left" />
            </button>
            <strong class="num">{{ year() }}</strong>
            <button
              type="button"
              class="btn icon ghost"
              aria-label="Año siguiente"
              (click)="year.set(year() + 1)"
            >
              <app-icon name="chevron-right" />
            </button>
            @if (!single()) {
              <button type="button" class="btn sm" (click)="apply(yearOf())">Todo el año</button>
            }
          </div>

          <div class="pp-months" role="group" aria-label="Meses del año">
            @for (name of monthNames; track $index) {
              <button
                type="button"
                class="btn pp-month"
                [class.is-anchor]="anchor() === monthKey($index)"
                [attr.aria-pressed]="selected($index)"
                (click)="pick($index)"
              >
                {{ name }}
              </button>
            }
          </div>

          @if (!single()) {
            <p class="pp-hint muted" aria-live="polite">
              @if (anchor()) {
                Pulsa otro mes para completar el rango.
              } @else {
                Pulsa un mes, o dos para elegir un rango.
              }
            </p>
          }
        </div>
      </div>
    }
  `,
})
export class PeriodPicker {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Current period; `{ from: null, to: null }` means the whole history. */
  readonly period = input.required<Period>();
  /** Whether the screen allows no limit (Movements does, Summary does not). */
  readonly allowAll = input(false);
  /**
   * Single-month mode (the calendar): one click picks a month and closes the popover; the period
   * in and out is always a single month (`from === to`).
   */
  readonly single = input(false);
  readonly periodChange = output<Period>();

  protected readonly monthNames = MONTH_NAMES;
  protected readonly open = signal(false);
  protected readonly anchor = signal<string | null>(null);
  private readonly pop = viewChild<ElementRef<HTMLElement>>('pop');
  /** How far the panel moves from the button's left edge to stay inside the page. */
  protected readonly shift = signal(0);
  protected readonly year = signal(Number(todayIn(DEFAULT_TIME_ZONE).slice(0, 4)));

  protected readonly label = computed(() => {
    const period = this.period();
    if (this.single() && period.from) return singleMonthLabel(period.from);
    return wholeYear(period) ?? periodLabel(period);
  });
  protected readonly presets = computed(() => {
    const current = monthOf(todayIn(DEFAULT_TIME_ZONE));
    return this.single() ? singleMonthPresets(current) : periodPresets(current, this.allowAll());
  });

  constructor() {
    afterRenderEffect({
      earlyRead: () => {
        const pop = this.pop()?.nativeElement;
        if (pop) this.shift.set(this.measureShift(pop));
      },
    });
  }

  /** Under the button, or lined up with its right edge where the panel would leave the page. */
  private measureShift(pop: HTMLElement): number {
    const root = document.documentElement;
    const gutter = parseFloat(getComputedStyle(root).getPropertyValue('--page-gutter')) || 0;
    const trigger = this.host.nativeElement.getBoundingClientRect();
    // On a big screen the column of the page ends well before the window.
    const page = this.host.nativeElement.closest('.page');
    const end = page
      ? page.getBoundingClientRect().right - parseFloat(getComputedStyle(page).paddingRight)
      : root.clientWidth - gutter;
    if (trigger.left + pop.offsetWidth <= end) return 0;
    return Math.max(gutter - trigger.left, trigger.width - pop.offsetWidth);
  }

  protected toggle(): void {
    if (this.open()) {
      this.close();
      return;
    }
    // Opens on the year of the selected period.
    const from = this.period().from;
    if (from) this.year.set(Number(from.slice(0, 4)));
    this.anchor.set(null);
    this.open.set(true);
  }

  protected close(): void {
    this.open.set(false);
    this.anchor.set(null);
  }

  protected onDocumentClick(event: Event): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.close();
  }

  protected monthKey(index: number): string {
    return `${this.year()}-${String(index + 1).padStart(2, '0')}`;
  }

  protected selected(index: number): boolean {
    const period = this.period();
    if (!period.from && !period.to) return false;
    return monthInPeriod(this.monthKey(index), period);
  }

  protected yearOf(): Period {
    return yearPeriod(String(this.year()));
  }

  protected pick(index: number): void {
    const month = this.monthKey(index);
    if (this.single()) {
      this.apply({ from: month, to: month });
      return;
    }
    const anchor = this.anchor();
    if (anchor === null) {
      this.anchor.set(month);
      this.periodChange.emit({ from: month, to: month });
    } else {
      this.periodChange.emit(rangeBetween(anchor, month));
      this.close();
    }
  }

  protected apply(period: Period): void {
    this.periodChange.emit(period);
    this.close();
  }
}
