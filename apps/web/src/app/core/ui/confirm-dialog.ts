import { Component, DestroyRef, inject, signal, viewChild } from '@angular/core';
import { ConfirmationService, type Confirmation } from 'primeng/api';
import { CardModal } from './card-modal';

/**
 * The questions of a screen («¿Borrar la lista?»), asked with the `ConfirmationService` it provides
 * (`question` and `dangerQuestion`): a sheet with its two buttons on a phone, a small dialog on a
 * computer. To leave it in any other way is to answer no.
 */
@Component({
  selector: 'app-confirm-dialog',
  imports: [CardModal],
  styles: `
    p {
      margin: 0;
      color: var(--muted);
      line-height: 22px;
      white-space: pre-line;
    }
  `,
  template: `
    @for (ask of asked(); track ask) {
      <app-card-modal
        role="alertdialog"
        short
        detached
        [guarded]="false"
        [width]="440"
        [heading]="ask.header ?? ''"
        [saveLabel]="ask.acceptLabel ?? 'Aceptar'"
        [saveTone]="ask.acceptButtonProps?.severity === 'danger' ? 'danger' : 'primary'"
        saveWide
        [cancelLabel]="ask.rejectLabel ?? 'Cancelar'"
        (confirmed)="accept()"
        (closed)="gone()"
      >
        <p>{{ ask.message }}</p>
      </app-card-modal>
    }
  `,
})
export class ConfirmDialog {
  protected readonly asked = signal<readonly Confirmation[]>([]);
  private readonly modal = viewChild(CardModal);
  private accepted = false;

  constructor() {
    const questions = inject(ConfirmationService).requireConfirmation$.subscribe((ask) => {
      this.accepted = false;
      // A new one takes the place of the last, also while it leaves.
      this.asked.set(ask ? [ask] : []);
    });
    inject(DestroyRef).onDestroy(() => questions.unsubscribe());
  }

  protected accept(): void {
    const [ask] = this.asked();
    if (!ask || this.accepted) return;
    this.accepted = true;
    this.modal()?.close();
    ask.accept?.();
  }

  protected gone(): void {
    if (!this.accepted) this.asked()[0]?.reject?.();
    this.asked.set([]);
  }
}
