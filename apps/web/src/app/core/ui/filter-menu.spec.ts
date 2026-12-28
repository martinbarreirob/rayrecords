import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FilterMenu } from './filter-menu';
import { PHONE_QUERY } from './viewport';

@Component({
  imports: [FilterMenu],
  template: `
    <app-filter-menu [count]="count()" (cleared)="count.set(0)">
      <div class="field"><input class="probe" /></div>
    </app-filter-menu>
  `,
})
class Host {
  readonly count = signal(0);
}

describe('FilterMenu', () => {
  function render(count = 0) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.count.set(count);
    document.body.append(fixture.nativeElement as HTMLElement);
    fixture.detectChanges();
    const button = () =>
      (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button')!;
    const press = (target: HTMLElement) => {
      target.click();
      fixture.detectChanges();
    };
    return { fixture, button, press };
  }

  const clear = () =>
    [...document.querySelectorAll('button')].find(
      (node) => node.textContent?.trim() === 'Quitar filtros',
    );

  afterEach(() => {
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
    document.body.replaceChildren();
  });

  it('keeps the filters out of the page until its button is pressed', () => {
    const { button, press } = render();
    expect(button().getAttribute('aria-expanded')).toBe('false');
    press(button());
    expect(button().getAttribute('aria-expanded')).toBe('true');
    const dialog = document.querySelector('.probe')!.closest('[role="dialog"]');
    expect(dialog?.getAttribute('aria-label')).toBe('Filtros');
  });

  it('says how many are on, and offers to take them off only then', () => {
    const { fixture, button, press } = render(2);
    expect(button().querySelector('.count')?.textContent).toBe('2');
    press(button());
    press(clear()!);
    expect(fixture.componentInstance.count()).toBe(0);
    expect(button().querySelector('.count')).toBeNull();
    expect(clear()).toBeUndefined();
  });

  it('opens a bottom sheet on a phone, with the count in the name of its button', () => {
    vi.stubGlobal('matchMedia', (media: string) => ({ matches: media === PHONE_QUERY }));
    const { button, press } = render(1);
    expect(button().getAttribute('aria-label')).toBe('Filtros, 1 puesto');
    press(button());
    expect(document.querySelector('app-bottom-sheet .probe')).not.toBeNull();
    expect(button().getAttribute('aria-expanded')).toBe('true');
  });
});
