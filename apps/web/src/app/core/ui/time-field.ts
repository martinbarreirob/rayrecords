import {
  Component,
  ElementRef,
  ViewEncapsulation,
  booleanAttribute,
  effect,
  forwardRef,
  inject,
  input,
  model,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { NG_VALUE_ACCESSOR, type ControlValueAccessor } from '@angular/forms';
import { normalizeTime, shiftTime } from './date-time-logic';
import { prefersNativePickers } from './native-pickers';
import { TimeWheel } from './time-wheel';

/** Text that is already a full time (`9:30`, `0930`, `17.05`...): saved without waiting for blur. */
const COMPLETE = /^(\d{1,2}[:.hH]\d{2}|\d{4})$/;

/** Space between the field and its wheel, and between the wheel and the edge of the window. */
const GAP = 6;
const EDGE = 8;

let nextId = 0;

/**
 * Time field. The value is a `HH:mm` string (empty = `''`), the same one an `<input type="time">` gives.
 *
 * Pressed, it opens a wheel with the hours and the minutes (`TimeWheel`), the same one on a phone and
 * on a computer: that of the system changes from one to another, and the one of iOS takes a width of
 * its own that pushes the form to a side.
 *
 * With a mouse it is written in too, with a soft mask. It accepts `930`, `9:30`, `09.30` or `17` and
 * leaves it as `HH:mm`; up/down add or subtract 15 minutes (Shift: 1 hour). An impossible time
 * (`25:70`) is shown in red while typing and, on blur, goes back to the last valid value.
 *
 * Use it with `[(value)]="signal"` or with `ngModel` / reactive forms.
 */
@Component({
  selector: 'app-time-field',
  imports: [TimeWheel],
  encapsulation: ViewEncapsulation.None,
  host: {
    class: 'rr-time-field is-pick',
    '(focusout)': 'left($event)',
    '(keydown.escape)': 'escape($event)',
  },
  providers: [
    { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => TimeField), multi: true },
  ],
  styles: `
    @use './field-pill' as *;
    @use './surface';

    @include pill('app-time-field');

    .rr-time-field {
      display: block;
      min-width: 0;
    }

    .rr-time-field .select {
      font-family: inherit;
      font-size: var(--text-base);
      font-variant-numeric: tabular-nums;

      &:read-only {
        caret-color: transparent;
        cursor: pointer;
      }
    }

    /* On top of everything, wherever its field is: no sheet or panel clips it. */
    .rr-time-wheel {
      @include surface.menu;

      position: fixed;
      inset: auto;
      z-index: var(--z-menu);
      box-sizing: border-box;
      width: 232px;
      margin: 0;
      padding: var(--space-3);
      --from-y: -6px;
      animation: rise-in var(--motion) var(--ease);

      .foot {
        display: flex;
        justify-content: space-between;
        gap: var(--space-2);
        margin-top: var(--space-2);

        .primary {
          flex: 1 1 auto;
        }
      }
    }

    @media (width <= 767px), (pointer: coarse) {
      .rr-time-field .select {
        min-height: var(--touch-target);
        font-size: max(16px, var(--text-base));
      }

      .rr-time-wheel .foot .btn {
        min-height: var(--touch-target);
      }
    }
  `,
  template: `
    <input
      #field
      class="select"
      type="text"
      role="combobox"
      aria-haspopup="dialog"
      autocomplete="off"
      maxlength="5"
      [placeholder]="touch ? '--:--' : 'HH:mm'"
      [attr.inputmode]="touch ? 'none' : 'numeric'"
      [readOnly]="touch"
      [attr.id]="inputId() ?? null"
      [attr.aria-label]="ariaLabel() ?? null"
      [attr.aria-invalid]="invalid() ? 'true' : null"
      [attr.aria-expanded]="open()"
      [attr.aria-controls]="open() ? wheelId : null"
      [required]="required()"
      [disabled]="disabled()"
      [value]="text()"
      (click)="open.set(true)"
      (input)="onInput($any($event.target))"
      (keydown)="onKeydown($event)"
      (blur)="onBlur()"
    />
    @if (open()) {
      <div
        #pop
        class="rr-time-wheel"
        popover="manual"
        role="dialog"
        aria-label="Elegir la hora"
        [id]="wheelId"
        (mousedown)="$event.preventDefault()"
        (click)="$event.preventDefault()"
      >
        <app-time-wheel
          #wheel
          [value]="value()"
          (valueChange)="turned($event)"
          (keydown.enter)="done(); $event.preventDefault()"
        />
        <div class="foot">
          @if (!required() && value()) {
            <button type="button" class="btn sm" (click)="empty()">Borrar</button>
          }
          <button type="button" class="btn primary sm" (click)="done()">Listo</button>
        </div>
      </div>
    }
  `,
})
export class TimeField implements ControlValueAccessor {
  /** Time as `HH:mm`; `''` if none. */
  readonly value = model('');
  readonly inputId = input<string>();
  readonly ariaLabel = input<string>();
  readonly required = input(false, { transform: booleanAttribute });

  /** With a finger it is only picked: writing in it would bring the keyboard over the wheel. */
  protected readonly touch = prefersNativePickers();
  protected readonly disabled = signal(false);
  protected readonly open = signal(false);
  protected readonly wheelId = `time-field-wheel-${nextId++}`;
  /** What the field shows (can be ahead of the value while typing). */
  protected readonly text = signal('');
  protected readonly invalid = signal(false);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  private readonly pop = viewChild<ElementRef<HTMLElement>>('pop');
  private readonly wheel = viewChild<TimeWheel>('wheel');

  private onChange: (value: string) => void = () => undefined;
  private onTouchedFn: () => void = () => undefined;

  constructor() {
    // The outside value (form, signal) wins over the text, unless it is the one just typed.
    effect(() => {
      const value = this.value();
      untracked(() => {
        if (normalizeTime(this.text()) !== value) this.text.set(value);
      });
    });
    // The wheel goes with its field, and closes with a press anywhere else.
    effect((onCleanup) => {
      const pop = this.pop()?.nativeElement;
      if (!pop) return;
      pop.showPopover?.();
      this.place(pop);
      const outside = (event: Event) => {
        if (!this.host.contains(event.target as Node)) this.leave();
      };
      const follow = (event: Event) => {
        if (!pop.contains(event.target as Node)) this.place(pop);
      };
      document.addEventListener('pointerdown', outside, true);
      document.addEventListener('scroll', follow, true);
      window.addEventListener('resize', follow);
      onCleanup(() => {
        document.removeEventListener('pointerdown', outside, true);
        document.removeEventListener('scroll', follow, true);
        window.removeEventListener('resize', follow);
      });
    });
  }

  writeValue(value: string | null): void {
    this.value.set(value ?? '');
  }

  registerOnChange(fn: (value: string) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouchedFn = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.disabled.set(disabled);
  }

  /** Under the field, or over it when it only fits there; at the end of a wide one, by its value. */
  private place(pop: HTMLElement): void {
    const at = this.field().nativeElement.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = pop;
    const left = at.width > 2 * width || this.touch ? at.right - width : at.left;
    const fits = at.bottom + GAP + height + EDGE <= window.innerHeight;
    const top = fits || at.top - GAP - height < EDGE ? at.bottom + GAP : at.top - GAP - height;
    pop.style.left = `${Math.max(EDGE, Math.min(left, window.innerWidth - width - EDGE))}px`;
    pop.style.top = `${Math.max(EDGE, Math.min(top, window.innerHeight - height - EDGE))}px`;
  }

  protected turned(time: string): void {
    this.invalid.set(false);
    this.text.set(time);
    this.commit(time);
  }

  /** The time in sight is the one chosen, also when it was not turned; what is being typed goes first. */
  protected done(): void {
    const typed = normalizeTime(this.text());
    if (typed && typed !== this.value()) this.settle();
    else this.turned(this.wheel()!.settled());
    this.close();
  }

  /** Closes it with what it was turned to, though it is still turning; unturned, it says nothing. */
  private leave(): void {
    const wheel = this.wheel();
    const time = wheel?.settled();
    if (time && time !== wheel!.shown()) this.turned(time);
    this.open.set(false);
  }

  protected empty(): void {
    this.turned('');
    this.close();
  }

  private close(): void {
    this.open.set(false);
    this.field().nativeElement.focus({ preventScroll: true });
  }

  /** The focus went on to another field. */
  protected left(event: FocusEvent): void {
    const to = event.relatedTarget as Node | null;
    if (to && !this.host.contains(to)) this.leave();
  }

  /** Only the wheel: the key goes no further, to the form around it. */
  protected escape(event: Event): void {
    if (!this.open()) return;
    event.stopPropagation();
    event.preventDefault();
    this.close();
  }

  protected commit(value: string): void {
    if (value === this.value()) return;
    this.value.set(value);
    this.onChange(value);
  }

  /** Accepts only digits and separators; saves as soon as the time is complete. */
  protected onInput(field: HTMLInputElement): void {
    const text = field.value.replace(/[^0-9:.hH]/g, '');
    // If the text does not change (a disallowed key was typed) the template does not repaint: clean it by hand.
    if (field.value !== text) field.value = text;
    this.text.set(text);
    const normalized = normalizeTime(text);
    this.invalid.set(normalized === null && (COMPLETE.test(text) || text.length >= 5));
    if (text === '') this.commit('');
    else if (COMPLETE.test(text) && normalized) this.commit(normalized);
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (this.touch && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      this.open.set(true);
      return;
    }
    if (event.key === 'Enter') {
      // Form submit runs after this event: what was typed is saved first.
      this.settle();
      if (this.open()) {
        event.preventDefault();
        this.leave();
      }
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const step = (event.shiftKey ? 60 : 15) * (event.key === 'ArrowUp' ? 1 : -1);
      const current = normalizeTime(this.text()) || this.value();
      const next = shiftTime(current, current ? step : 0);
      this.turned(next);
    }
  }

  protected onBlur(): void {
    this.settle();
    this.onTouchedFn();
  }

  /** Ends editing: normalized time if valid; otherwise goes back to the last good value. */
  private settle(): void {
    const normalized = normalizeTime(this.text());
    if (normalized === null) {
      this.text.set(this.value());
    } else {
      this.text.set(normalized);
      this.commit(normalized);
    }
    this.invalid.set(false);
  }
}
