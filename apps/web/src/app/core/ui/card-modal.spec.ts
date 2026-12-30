import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CardModal } from './card-modal';
import { lossQuestion } from './modal.testing';

@Component({
  imports: [CardModal],
  template: `
    <app-card-modal label="Nota" (closing)="log.push('closing')" (closed)="log.push('closed')">
      <button type="button">Primero</button>
      <input data-autofocus />
    </app-card-modal>
  `,
})
class Host {
  readonly log: string[] = [];
}

/** Reading, editing (a step in) and another one opened from it. */
@Component({
  imports: [CardModal],
  template: `
    <app-card-modal
      class="steps"
      [open]="open()"
      [heading]="editing() ? 'Editar' : 'Ver'"
      [back]="editing()"
      (backed)="editing.set(false)"
      [saveLabel]="editing() ? 'Guardar' : ''"
      [error]="error()"
      (confirmed)="log.push('saved')"
      (closed)="log.push('closed'); open.set(false)"
    >
      @if (editing()) {
        <input class="name" />
      } @else {
        <p>Datos</p>
        <input class="search" />
      }
      @if (nested()) {
        <app-card-modal
          class="nested"
          heading="Proveedor"
          saveLabel="Añadir"
          (closed)="log.push('nested closed'); nested.set(false)"
        >
          <input class="supplier" />
        </app-card-modal>
      }
    </app-card-modal>
  `,
})
class Steps {
  readonly open = signal(true);
  readonly editing = signal(false);
  readonly nested = signal(false);
  readonly error = signal('');
  readonly log: string[] = [];
}

describe('CardModal', () => {
  const escape = (target: Element) =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    document.querySelectorAll('div:has(> app-card-modal)').forEach((el) => el.remove());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe('on its own', () => {
    function render() {
      const fixture = TestBed.createComponent(Host);
      const el = fixture.nativeElement as HTMLElement;
      document.body.append(el);
      fixture.detectChanges();
      return { el, log: fixture.componentInstance.log, input: el.querySelector('input')! };
    }

    it('takes the focus and closes once with Escape, saying first that it is leaving', () => {
      const { log, input } = render();
      expect(document.activeElement).toBe(input);

      escape(input);
      escape(input);
      expect(log).toEqual(['closing']);
      vi.runAllTimers();
      expect(log).toEqual(['closing', 'closed']);
    });

    it('closes with a click outside, not with a selection dragged out nor a double click', () => {
      const { el, log } = render();
      const backdrop = el.querySelector('.backdrop')!;
      const press = (from: Element, detail = 1) => {
        from.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        backdrop.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
      };

      press(el.querySelector('input')!);
      press(backdrop, 2);
      expect(log).toEqual([]);
      press(backdrop);
      expect(log).toEqual(['closing']);
    });
  });

  for (const phone of [true, false]) {
    describe(phone ? 'steps of a sheet, on a phone' : 'steps of a dialog, on a computer', () => {
      function render() {
        vi.stubGlobal('matchMedia', (query: string) => ({
          matches: phone && query.includes('width'),
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        }));
        const fixture = TestBed.createComponent(Steps);
        const host = fixture.componentInstance;
        document.body.append(fixture.nativeElement as HTMLElement);
        const see = () => {
          fixture.detectChanges();
          vi.advanceTimersByTime(10);
          fixture.detectChanges();
        };
        see();
        const q = <T extends HTMLElement>(css: string) => document.querySelector<T>(css);
        const press = (css: string) => {
          q(css)!.click();
          see();
        };
        const type = (css: string) => {
          q(css)!.dispatchEvent(new Event('input', { bubbles: true }));
          see();
        };
        const frames = () => document.querySelectorAll('.steps :is(.sheet, .panel)');
        const edit = () => {
          host.editing.set(true);
          see();
        };
        return { fixture, host, see, q, press, type, frames, edit };
      }

      it('is one frame that changes, and the arrow goes back', () => {
        const { host, q, press, frames, edit } = render();
        const [frame] = frames();
        expect(q('[aria-label="Volver"]')).toBeNull();
        edit();
        expect([...frames()]).toEqual([frame]);
        expect(q('h2')!.textContent).toBe('Editar');
        // On a phone the button that saves is a tick, with its name for who does not see it.
        const save = q('.btn.primary')!;
        expect(phone ? save.getAttribute('aria-label') : save.textContent!.trim()).toBe('Guardar');
        save.click();
        expect(host.log).toEqual(['saved']);
        press('[aria-label="Volver"]');
        expect(q('h2')!.textContent).toBe('Ver');
        expect(host.log).toEqual(['saved']);
      });

      it('asks before losing what is written, and «Seguir editando» loses nothing', () => {
        const { host, q, press, type, edit } = render();
        edit();
        type('.name');
        press('[aria-label="Volver"]');
        expect(host.editing()).toBe(true);
        press('.ask-card .btn:not(.danger)');
        expect(lossQuestion()).toBeNull();
        expect(q('.name')).not.toBeNull();

        press('[aria-label="Volver"]');
        press('.ask-card .btn.danger');
        expect(host.editing()).toBe(false);
        expect(host.open()).toBe(true);
      });

      it('Escape asks too, takes the question away and goes one step back', () => {
        const { host, q, see, type, edit } = render();
        const press = () => {
          escape(q('.name')!);
          see();
        };
        edit();
        type('.name');
        press();
        expect(lossQuestion()).not.toBeNull();
        press();
        expect(lossQuestion()).toBeNull();
        expect(host.editing()).toBe(true);

        host.editing.set(false);
        see();
        edit();
        press();
        expect(host.editing()).toBe(false);
        expect(host.open()).toBe(true);
        vi.advanceTimersByTime(400);
        expect(host.log).toEqual([]);
      });

      it('remembers what was written before a step in, once back', () => {
        const { host, q, press, type, edit } = render();
        type('.search');
        edit();
        // Nothing was written in the step itself.
        press('[aria-label="Volver"]');
        expect(host.editing()).toBe(false);
        escape(q('.search')!);
        TestBed.tick();
        expect(lossQuestion()).not.toBeNull();
      });

      it('shows what went wrong out of what scrolls', () => {
        const { host, q, see, edit } = render();
        edit();
        host.error.set('No se pudo guardar');
        see();
        const alert = q('.steps [role="alert"]')!;
        expect(alert.textContent).toBe('No se pudo guardar');
        expect(alert.closest('.sheet-body, .modal-body')).toBeNull();
      });

      it('one opened from another is over it, and goes back to it', () => {
        const { host, q, press, see, edit } = render();
        edit();
        host.nested.set(true);
        see();
        const nested = q('.nested')!;
        expect(nested.parentElement).toBe(document.body);
        // On a phone it is a step more of the same sheet: the one under it is not seen.
        expect(!!nested.querySelector('[aria-label="Volver"]')).toBe(phone);
        expect(!!q('.sheet.covered')).toBe(phone);

        escape(nested.querySelector('input')!);
        see();
        vi.advanceTimersByTime(400);
        see();
        expect(host.log).toEqual(['nested closed']);
        expect(q('.sheet.covered')).toBeNull();
        expect(host.open()).toBe(true);
        press(phone ? '.sheet [aria-label="Volver"]' : '.panel [aria-label="Volver"]');
        expect(host.editing()).toBe(false);
      });
    });
  }
});
