import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';

/**
 * «Hay cambios sin guardar», over the sheet or the dialog it is about (which is `inert` meanwhile):
 * at its foot on a phone, in the middle on a computer. It takes the focus and, when the user goes on,
 * gives it back to the field that was being written.
 */
@Component({
  selector: 'app-loss-question',
  host: { class: 'ask', '(click)': '$event.stopPropagation()' },
  styles: `
    @use './breakpoints' as bp;

    :host {
      position: absolute;
      inset: 0;
      z-index: 2;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: var(--space-3);
      border-radius: inherit;
      background: var(--overlay);
      animation: fade-in var(--motion) var(--ease);
    }

    .ask-card {
      display: grid;
      gap: var(--space-2);
      width: min(320px, 100%);
      padding: var(--space-4);
      border-radius: var(--radius-xl);
      background: var(--surface);
      animation: pop-in var(--motion) var(--ease);

      p {
        margin: 0 0 var(--space-1);
        text-align: center;
      }

      .btn {
        --control-height: var(--control-height-lg);
      }
    }

    @include bp.below(tablet) {
      :host {
        align-items: flex-end;
        padding-bottom: calc(var(--space-3) + env(safe-area-inset-bottom, 0px));
      }

      .ask-card {
        width: 100%;
      }
    }
  `,
  template: `
    <div class="ask-card" role="alertdialog" [attr.aria-label]="loss()">
      <p>{{ loss() }}</p>
      <button type="button" class="btn danger" (click)="discard()">
        {{ discardLabel() }}
      </button>
      <button #stay type="button" class="btn" (click)="stayed.emit()">{{ stayLabel() }}</button>
    </div>
  `,
})
export class LossQuestion {
  readonly loss = input('Hay cambios sin guardar.');
  readonly discardLabel = input('Descartar los cambios');
  readonly stayLabel = input('Seguir editando');
  readonly discarded = output<void>();
  readonly stayed = output<void>();

  private readonly stay = viewChild.required<ElementRef<HTMLElement>>('stay');
  private lost = false;

  constructor() {
    const field = document.activeElement;
    afterNextRender(() => this.stay().nativeElement.focus());
    // Once what is under it can be reached again: the field, or the sheet when it is gone.
    const frame = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    inject(DestroyRef).onDestroy(() => {
      const around = frame.parentElement?.closest<HTMLElement>('[tabindex="-1"]');
      queueMicrotask(() => {
        if (this.lost) return;
        const back = field instanceof HTMLElement && field.isConnected ? field : around;
        back?.focus({ preventScroll: true });
      });
    });
  }

  protected discard(): void {
    this.lost = true;
    this.discarded.emit();
  }
}
