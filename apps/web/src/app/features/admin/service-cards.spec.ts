import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import {
  SECTION_IDS,
  TEAM_SECTION,
  sectionsOf,
  type SectionId,
  type ServiceId,
} from '@rayrecords/shared';
import { ADMIN_SERVICES_NOTE, ServiceCards } from './service-cards';

@Component({
  imports: [ServiceCards],
  template: `
    <app-service-cards
      idPrefix="test-service"
      [admin]="admin()"
      [invalid]="invalid()"
      describedBy="test-error"
      [(sections)]="sections"
    />
  `,
})
class Host {
  readonly sections = signal<SectionId[]>(sectionsOf('personal').slice());
  readonly admin = signal(false);
  readonly invalid = signal(false);
}

describe('ServiceCards', () => {
  let fixture: ComponentFixture<Host>;
  const root = () => fixture.nativeElement as HTMLElement;
  const inputs = () => [...root().querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
  const input = (service: ServiceId) =>
    root().querySelector<HTMLInputElement>(`#test-service-${service}`)!;
  const card = (service: ServiceId) =>
    root().querySelector<HTMLElement>(`[data-service="${service}"]`)!;
  const chips = (service: ServiceId) => [
    ...card(service).querySelectorAll<HTMLButtonElement>('.chip'),
  ];
  const detail = (service: ServiceId) =>
    card(service).querySelector('.detail')?.textContent?.trim();
  const chosen = () => fixture.componentInstance.sections();
  function press(element: HTMLElement): void {
    element.click();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('shows a card per service: a switch, and its sections only while it is on', () => {
    expect(inputs().map((box) => box.id)).toEqual([
      'test-service-personal',
      'test-service-management',
      'test-service-restaurant',
      'test-service-appointments',
    ]);
    expect(inputs().map((box) => box.checked)).toEqual([true, false, false, false]);
    expect(chips('personal').map((chip) => chip.textContent?.trim())).toEqual([
      'Notas',
      'Listas',
      'Calendario',
      'Gastos',
    ]);
    expect(chips('personal').every((chip) => chip.getAttribute('aria-pressed') === 'true')).toBe(
      true,
    );
    expect(chips('management')).toEqual([]);
    expect(detail('personal')).toBe('4 de 4 secciones');
    expect(detail('management')).toContain('stock');
    // Both are read with the switch.
    expect(input('management').getAttribute('aria-describedby')).toBe(
      card('management').querySelector('.detail')!.id,
    );
    expect(root().querySelector('[role="group"]')?.getAttribute('aria-label')).toBe('Servicios');
  });

  it('turns a whole service on and off from its header, keeping the canonical order', () => {
    press(card('restaurant').querySelector<HTMLElement>('.name')!);
    expect(chosen()).toEqual([...sectionsOf('personal'), ...sectionsOf('restaurant')]);
    expect(chips('restaurant')).toHaveLength(4);
    press(input('personal'));
    expect(chosen()).toEqual(sectionsOf('restaurant'));
    expect(chips('personal')).toEqual([]);
  });

  it('stays half way with some of the sections, and pressing it turns the rest on', () => {
    press(chips('personal')[1]!);
    expect(chosen()).toEqual(['personal.notes', 'personal.calendar', 'personal.expenses']);
    expect(chips('personal')[1]!.getAttribute('aria-pressed')).toBe('false');
    expect(input('personal').indeterminate).toBe(true);
    expect(input('personal').checked).toBe(false);
    expect(detail('personal')).toBe('3 de 4 secciones');

    press(input('personal'));
    expect(chosen()).toEqual(sectionsOf('personal'));
    expect(input('personal').indeterminate).toBe(false);
    expect(input('personal').checked).toBe(true);
  });

  it('with the last section off the service is off, and the focus goes to its switch', () => {
    fixture.componentInstance.sections.set(['personal.notes']);
    fixture.detectChanges();
    chips('personal')[0]!.focus();
    press(chips('personal')[0]!);
    expect(chosen()).toEqual([]);
    expect(chips('personal')).toEqual([]);
    expect(document.activeElement).toBe(input('personal'));
  });

  it('follows the bound list when it changes from outside', () => {
    fixture.componentInstance.sections.set([...sectionsOf('management')]);
    fixture.detectChanges();
    expect(inputs().map((box) => box.checked)).toEqual([false, true, false, false]);
  });

  it('an admin chooses too, with a note that the administration stays', () => {
    expect(root().querySelector('.admin-note')).toBeNull();
    fixture.componentInstance.admin.set(true);
    fixture.componentInstance.sections.set([...SECTION_IDS]);
    fixture.detectChanges();
    expect(root().querySelector('.admin-note')?.textContent?.trim()).toBe(ADMIN_SERVICES_NOTE);
    press(input('management'));
    expect(chosen()).toHaveLength(SECTION_IDS.length - sectionsOf('management').length);
  });

  it('asks who gives the appointments, and a team is never part of the whole service', () => {
    expect(root().querySelector('.who')).toBeNull();
    press(input('appointments'));
    expect(chosen()).not.toContain(TEAM_SECTION);
    const choices = () => [...root().querySelectorAll<HTMLButtonElement>('.choices button')];
    const pressed = () => choices().map((b) => b.getAttribute('aria-pressed'));
    expect(pressed()).toEqual(['true', 'false']);
    press(choices()[1]!);
    expect(chosen()).toContain(TEAM_SECTION);
    expect(pressed()).toEqual(['false', 'true']);
    // Its chips are the other sections, and with the last one off the team goes too.
    for (const id of sectionsOf('appointments').filter((id) => id !== TEAM_SECTION)) {
      press(chips('appointments').find((c) => c.dataset['section'] === id)!);
    }
    expect(chosen()).not.toContain(TEAM_SECTION);
    expect(root().querySelector('.who')).toBeNull();
  });

  it('marks the group as wrong and points to the message when asked', () => {
    const group = root().querySelector('[role="group"]')!;
    expect(group.getAttribute('aria-invalid')).toBeNull();
    fixture.componentInstance.invalid.set(true);
    fixture.detectChanges();
    expect(group.getAttribute('aria-invalid')).toBe('true');
    expect(group.getAttribute('aria-describedby')).toBe('test-error');
  });
});
