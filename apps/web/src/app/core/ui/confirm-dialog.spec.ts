import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ConfirmationService } from 'primeng/api';
import { ConfirmDialog } from './confirm-dialog';
import { dangerQuestion } from './confirmations';
import { gone, modal, modalSave } from './modal.testing';

@Component({
  imports: [ConfirmDialog],
  providers: [ConfirmationService],
  template: '<app-confirm-dialog />',
})
class Host {
  readonly service = inject(ConfirmationService);
}

describe('ConfirmDialog', () => {
  async function ask() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const accept = vi.fn();
    const reject = vi.fn();
    fixture.componentInstance.service.confirm(
      dangerQuestion({
        header: 'Borrar la lista',
        message: '¿Borrar «Compra»?',
        acceptLabel: 'Borrar',
        accept,
        reject,
      }),
    );
    await fixture.whenStable();
    return { fixture, accept, reject };
  }

  it('starts on the answer that changes nothing, and goes ahead once', async () => {
    const { fixture, accept, reject } = await ask();
    expect(modal('Borrar la lista')?.textContent).toContain('¿Borrar «Compra»?');
    expect(document.activeElement?.textContent?.trim()).toBe('Cancelar');
    const go = modalSave();
    expect(go.classList).toContain('danger');
    go.click();
    go.click();
    await gone(fixture);
    expect(accept).toHaveBeenCalledTimes(1);
    expect(reject).not.toHaveBeenCalled();
    expect(modal()).toBeNull();
  });

  it('is a no when it is left in any other way', async () => {
    const { fixture, accept, reject } = await ask();
    modal()!.querySelector<HTMLButtonElement>('[aria-label="Cerrar"]')!.click();
    await gone(fixture);
    expect(reject).toHaveBeenCalledTimes(1);
    expect(accept).not.toHaveBeenCalled();
  });
});
