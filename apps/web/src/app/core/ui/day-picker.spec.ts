import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { DayPicker } from './day-picker';

@Component({
  imports: [DayPicker],
  template: `
    <app-day-picker
      [value]="date()"
      today="2026-12-10"
      [week]="week()"
      (valueChange)="date.set($event)"
    />
    <p class="outside">Fuera</p>
  `,
})
class Host {
  readonly date = signal('2026-12-10');
  readonly week = signal(false);
}

describe('DayPicker', () => {
  async function setup() {
    const fixture = TestBed.createComponent(Host);
    await settle(fixture);
    return fixture;
  }

  async function settle(fixture: ComponentFixture<unknown>) {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const el = (fixture: ComponentFixture<Host>) => fixture.nativeElement as HTMLElement;
  const button = (fixture: ComponentFixture<Host>, label: string) =>
    [...el(fixture).querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === label,
    );
  const trigger = (fixture: ComponentFixture<Host>) =>
    el(fixture).querySelector<HTMLButtonElement>('.trigger')!;
  const popover = (fixture: ComponentFixture<Host>) =>
    el(fixture).querySelector<HTMLElement>('[role="dialog"]');
  const day = (fixture: ComponentFixture<Host>, date: string) =>
    el(fixture).querySelector<HTMLButtonElement>(`.day[data-date="${date}"]`)!;

  it('shows the day compactly, with chevrons and «Hoy» always in its place, off on that day', async () => {
    const fixture = await setup();
    expect(trigger(fixture).textContent?.trim()).toBe('Jue 10 dic');
    expect(trigger(fixture).getAttribute('aria-label')).toBe(
      'Elegir fecha: jueves 10 de diciembre de 2026',
    );
    expect(button(fixture, 'Hoy')!.disabled).toBe(true);
    button(fixture, 'Día siguiente')!.click();
    await settle(fixture);
    expect(button(fixture, 'Hoy')!.disabled).toBe(false);
    expect(fixture.componentInstance.date()).toBe('2026-12-11');
    expect(trigger(fixture).textContent?.trim()).toBe('Vie 11 dic');
    button(fixture, 'Día anterior')!.click();
    await settle(fixture);
    button(fixture, 'Día anterior')!.click();
    await settle(fixture);
    expect(fixture.componentInstance.date()).toBe('2026-12-09');
    button(fixture, 'Hoy')!.click();
    await settle(fixture);
    expect(fixture.componentInstance.date()).toBe('2026-12-10');
    expect(button(fixture, 'Hoy')!.disabled).toBe(true);
    fixture.destroy();
  });

  it('marks and picks whole weeks when the screen shows one', async () => {
    const fixture = await setup();
    fixture.componentInstance.week.set(true);
    await settle(fixture);
    button(fixture, 'Semana siguiente')!.click();
    await settle(fixture);
    // From its Monday, whatever day it came from.
    expect(fixture.componentInstance.date()).toBe('2026-12-14');
    trigger(fixture).click();
    await settle(fixture);
    const picked = [...el(fixture).querySelectorAll<HTMLElement>('.day[aria-pressed="true"]')];
    expect(picked.map((node) => node.dataset['date'])).toEqual([
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
    ]);
    expect(el(fixture).querySelectorAll('tr.picked')).toHaveLength(1);
    fixture.destroy();
  });

  it('opens a month calendar on the day shown and picks another day', async () => {
    const fixture = await setup();
    expect(popover(fixture)).toBeNull();
    trigger(fixture).click();
    await settle(fixture);
    expect(trigger(fixture).getAttribute('aria-expanded')).toBe('true');
    expect(popover(fixture)!.textContent).toContain('diciembre 2026');
    expect(day(fixture, '2026-12-10').getAttribute('aria-pressed')).toBe('true');
    expect(day(fixture, '2026-12-10').getAttribute('aria-current')).toBe('date');
    expect(day(fixture, '2026-12-24').getAttribute('aria-label')).toBe(
      'jueves 24 de diciembre de 2026',
    );
    // The days around the month fill the weeks, muted.
    expect(day(fixture, '2026-11-30').classList.contains('out')).toBe(true);

    button(fixture, 'Mes siguiente')!.click();
    await settle(fixture);
    expect(popover(fixture)!.textContent).toContain('enero 2027');
    day(fixture, '2027-01-15').click();
    await settle(fixture);
    expect(fixture.componentInstance.date()).toBe('2027-01-15');
    expect(popover(fixture)).toBeNull();
    expect(trigger(fixture).textContent?.trim()).toBe('Vie 15 ene');
    expect(document.activeElement).toBe(trigger(fixture));
    fixture.destroy();
  });

  it('moves with the keyboard and closes with Escape or a click outside', async () => {
    const fixture = await setup();
    trigger(fixture).click();
    await settle(fixture);
    expect(document.activeElement).toBe(day(fixture, '2026-12-10'));
    const press = async (key: string) => {
      (document.activeElement as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true }),
      );
      await settle(fixture);
    };
    await press('ArrowRight');
    expect(document.activeElement).toBe(day(fixture, '2026-12-11'));
    await press('ArrowDown');
    expect(document.activeElement).toBe(day(fixture, '2026-12-18'));
    await press('Home');
    expect(document.activeElement).toBe(day(fixture, '2026-12-14'));
    await press('PageDown');
    expect(popover(fixture)!.textContent).toContain('enero 2027');
    expect(document.activeElement).toBe(day(fixture, '2027-01-14'));
    // Only the roving day is in the tab order.
    expect(day(fixture, '2027-01-14').tabIndex).toBe(0);
    expect(day(fixture, '2027-01-15').tabIndex).toBe(-1);
    await press('Escape');
    expect(popover(fixture)).toBeNull();
    expect(fixture.componentInstance.date()).toBe('2026-12-10');
    expect(document.activeElement).toBe(trigger(fixture));

    trigger(fixture).click();
    await settle(fixture);
    expect(popover(fixture)).not.toBeNull();
    el(fixture).querySelector<HTMLElement>('.outside')!.click();
    await settle(fixture);
    expect(popover(fixture)).toBeNull();
    fixture.destroy();
  });
});
