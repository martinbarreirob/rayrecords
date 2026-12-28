import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  Directive,
  ElementRef,
  Injector,
  TemplateRef,
  afterNextRender,
  contentChild,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { Icon } from '../../core/ui/icon';

/** What a card shows while it is read: `<ng-template cardRead>`. */
@Directive({ selector: 'ng-template[cardRead]' })
export class CardRead {
  readonly template = inject(TemplateRef);
}

/** The fields a card turns into with «Editar»: `<ng-template cardEdit>`. */
@Directive({ selector: 'ng-template[cardEdit]' })
export class CardEdit {
  readonly template = inject(TemplateRef);
}

/**
 * A card that reads as text and turns into fields in place with «Editar», with «Cancelar»
 * and «Guardar» under them, at the right. It owns whether it is editing and where the focus goes: the first field
 * on opening, «Editar» again on closing. The host fills the fields on `opened`, saves on `saved`
 * and calls `close()` once the save went through; a refused save leaves it open with the error.
 */
@Component({
  selector: 'app-edit-card',
  imports: [NgTemplateOutlet, Icon],
  styles: `
    @use '../../core/ui/breakpoints' as bp;

    :host {
      display: block;
      min-width: 0;
    }

    .card,
    .edit-form {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
      min-width: 0;
    }

    .card-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
      min-height: var(--control-height-sm);
    }

    .alert {
      margin: 0;
    }

    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: var(--space-2);
    }

    @include bp.below(tablet) {
      .actions .btn {
        flex: 1 1 auto;
      }
    }
  `,
  template: `
    <section class="card" [attr.aria-labelledby]="cardId()">
      <div class="card-head">
        <h2 [id]="cardId()">{{ heading() }}</h2>
        @if (!editing()) {
          <button
            type="button"
            [class]="'btn sm edit-' + name()"
            [attr.aria-describedby]="cardId()"
            (click)="open()"
          >
            <app-icon name="pencil" />
            Editar
          </button>
        }
      </div>
      @if (editing()) {
        <form
          class="edit-form"
          novalidate
          [attr.aria-labelledby]="cardId()"
          (submit)="submit($event)"
        >
          <ng-container [ngTemplateOutlet]="editView().template" />
          @if (error(); as message) {
            <p [id]="cardId() + '-error'" class="alert" role="alert">{{ message }}</p>
          }
          <div class="actions">
            <button type="button" [class]="'btn cancel-' + name()" (click)="close()">
              Cancelar
            </button>
            <button type="submit" [class]="'btn primary save-' + name()" [disabled]="!canSave()">
              Guardar
            </button>
          </div>
        </form>
      } @else {
        <ng-container [ngTemplateOutlet]="readView().template" />
      }
    </section>
  `,
})
export class EditCard {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly heading = input.required<string>();
  /** The id of the heading, which names the card and its form; the error is `<cardId>-error`. */
  readonly cardId = input.required<string>();
  /** Names the buttons for styles and tests: `edit-<name>`, `save-<name>`, `cancel-<name>`. */
  readonly name = input.required<string>();
  /** What takes the focus when the card opens (a selector inside the card). */
  readonly focus = input.required<string>();
  /** Something changed and nothing is being saved: «Guardar» is enabled. */
  readonly canSave = input(true);
  /** Why the last save was refused; shown above the buttons while editing. */
  readonly error = input('');

  /** The card is about to show its fields: fill them with what is stored. */
  readonly opened = output<void>();
  /** «Guardar» (or Enter in a field). */
  readonly saved = output<void>();

  protected readonly readView = contentChild.required(CardRead);
  protected readonly editView = contentChild.required(CardEdit);
  readonly editing = signal(false);

  /** Turns the card into fields and focuses the first one. */
  open(): void {
    this.opened.emit();
    this.editing.set(true);
    this.focusAfterRender(this.focus());
  }

  /** Back to reading (after a save, or «Cancelar», which drops what was typed). */
  close(): void {
    this.editing.set(false);
    this.focusAfterRender('.edit-' + this.name());
  }

  protected submit(event: Event): void {
    event.preventDefault();
    this.saved.emit();
  }

  private focusAfterRender(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }
}
