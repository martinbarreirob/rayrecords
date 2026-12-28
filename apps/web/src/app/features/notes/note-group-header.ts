import {
  Component,
  ElementRef,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import type { NoteGroup } from '@rayrecords/shared';
import { Dropdown } from '../../core/ui/dropdown';
import { Icon } from '../../core/ui/icon';
import { NoteBoardStore } from './note-board.store';

/**
 * Title of a group and the menu with what can be done with it, the same on the canvas and on a
 * phone. «Renombrar» turns the title into a field: Enter or leaving it saves, Escape cancels.
 */
@Component({
  selector: 'app-note-group-header',
  imports: [Dropdown, Icon],
  styles: `
    :host {
      display: flex;
      flex: 1;
      align-items: center;
      gap: var(--space-2);
      min-width: 0;
    }

    .title {
      flex: 1;
      min-width: 0;
      margin: 0;
      font-size: var(--text-lg);
      font-weight: 600;
      letter-spacing: -0.018em;
    }

    h2 {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    h2.untitled {
      color: var(--muted);
    }

    /* As the title it replaces, on a fill that says it can be written. */
    input.title {
      height: 32px;
      margin-left: -10px;
      padding: 0 10px;
      border: 0;
      border-radius: var(--radius-pill);
      background: var(--control);
      color: var(--text);
    }
  `,
  template: `
    @if (renaming()) {
      <input
        #field
        class="title"
        type="text"
        maxlength="120"
        autocomplete="off"
        aria-label="Título del grupo"
        placeholder="Título del grupo"
        [value]="group().title"
        (pointerdown)="$event.stopPropagation()"
        (keydown)="onKey($event, field)"
        (keyup)="$event.stopPropagation()"
        (blur)="finish(field.value)"
      />
    } @else {
      <h2 class="title" [class.untitled]="!group().title">
        {{ group().title || 'Grupo sin título' }}
      </h2>
    }
    <app-dropdown
      align="end"
      buttonClass="btn ghost icon sm"
      [label]="'Opciones del grupo ' + (group().title || 'sin título')"
      (pointerdown)="$event.stopPropagation()"
      (click)="$event.preventDefault()"
    >
      <app-icon trigger name="dots" />
      <div panel class="dd-menu" role="menu" [attr.aria-label]="group().title || 'Grupo'">
        <button type="button" data-pick role="menuitem" class="dd-opt" (click)="renaming.set(true)">
          Renombrar <app-icon name="pencil" />
        </button>
        <button
          type="button"
          data-pick
          role="menuitem"
          class="dd-opt"
          title="Quita el grupo; las notas se quedan donde están"
          (click)="dissolved.emit()"
        >
          Disolver <app-icon name="arrows-move" />
        </button>
        <button
          type="button"
          data-pick
          role="menuitem"
          class="dd-opt danger"
          (click)="removed.emit()"
        >
          Borrar grupo y notas <app-icon name="trash" />
        </button>
      </div>
    </app-dropdown>
  `,
})
export class NoteGroupHeader {
  private readonly store = inject(NoteBoardStore);
  readonly group = input.required<NoteGroup>();
  /** A group just made starts with its title ready to be written. */
  readonly fresh = input(false);
  readonly dissolved = output<void>();
  readonly removed = output<void>();

  protected readonly renaming = linkedSignal(() => this.fresh());
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');

  constructor() {
    effect(() => {
      const field = this.field()?.nativeElement;
      if (!field) return;
      untracked(() => {
        field.focus();
        field.select();
      });
    });
  }

  protected onKey(event: KeyboardEvent, field: HTMLInputElement): void {
    event.stopPropagation();
    if (event.key === 'Enter') this.finish(field.value);
    if (event.key === 'Escape') this.renaming.set(false);
  }

  /** Taking the field away blurs it, so it can get here twice: only the first one counts. */
  protected finish(value: string): void {
    if (!this.renaming()) return;
    this.renaming.set(false);
    const title = value.trim();
    if (title !== this.group().title) this.store.patchGroup(this.group().id, { title });
  }
}
