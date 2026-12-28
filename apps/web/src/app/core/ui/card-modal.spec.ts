import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CardModal } from './card-modal';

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

describe('CardModal', () => {
  function render() {
    const fixture = TestBed.createComponent(Host);
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    fixture.detectChanges();
    return { el, log: fixture.componentInstance.log, input: el.querySelector('input')! };
  }

  const escape = (target: Element) =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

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
