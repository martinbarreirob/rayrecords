import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { ServiceId } from '@rayrecords/shared';
import { ADMIN_SERVICES_NOTE, ServiceCards } from './service-cards';

@Component({
  imports: [ServiceCards],
  template: `
    <app-service-cards
      idPrefix="test-service"
      [admin]="admin()"
      [invalid]="invalid()"
      describedBy="test-error"
      [(services)]="services"
    />
  `,
})
class Host {
  readonly services = signal<ServiceId[]>(['personal']);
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
    root().querySelector<HTMLElement>(`label[data-service="${service}"]`)!;

  beforeEach(async () => {
    fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('shows one card per service with its icon, name and description', () => {
    expect(inputs().map((box) => box.id)).toEqual([
      'test-service-personal',
      'test-service-management',
      'test-service-restaurant',
      'test-service-appointments',
    ]);
    expect(card('personal').querySelector('.name')?.textContent?.trim()).toBe('Personal');
    expect(card('management').querySelector('.name')?.textContent?.trim()).toBe('Gestión');
    expect(card('restaurant').querySelector('.name')?.textContent?.trim()).toBe('Restauración');
    expect(card('personal').querySelector('.description')?.textContent?.trim()).toBe(
      'Notas, listas, calendario y gastos',
    );
    for (const service of ['personal', 'management', 'restaurant', 'appointments'] as const) {
      expect(card(service).querySelector('app-icon.icon')).not.toBeNull();
      // The description is read with the checkbox.
      expect(input(service).getAttribute('aria-describedby')).toBe(
        `test-service-${service}-description`,
      );
    }
    expect(root().querySelector('[role="group"]')?.getAttribute('aria-label')).toBe('Servicios');
  });

  it('marks the chosen cards with the check and the checked state', () => {
    expect(input('personal').checked).toBe(true);
    expect(card('personal').classList).toContain('checked');
    expect(card('personal').querySelector('.check app-icon')).not.toBeNull();
    expect(input('management').checked).toBe(false);
    expect(card('management').classList).not.toContain('checked');
    expect(card('management').querySelector('.check app-icon')).toBeNull();
  });

  it('toggles a service with a click on the card, keeping the canonical order', () => {
    card('restaurant').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.services()).toEqual(['personal', 'restaurant']);
    expect(card('restaurant').classList).toContain('checked');

    card('personal').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.services()).toEqual(['restaurant']);
    expect(input('personal').checked).toBe(false);
  });

  it('is a real checkbox per card: focusable, toggled by Space through the native control', () => {
    for (const box of inputs()) {
      expect(box.type).toBe('checkbox');
      expect(box.tabIndex).toBe(0);
      // The card is the label of its checkbox, so the whole card is its accessible target.
      expect(box.closest('label')).not.toBeNull();
    }
    const box = input('management');
    box.focus();
    expect(document.activeElement).toBe(box);
    // A browser turns Space on a focused checkbox into a click; jsdom does not, so do it here.
    box.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    box.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.services()).toEqual(['personal', 'management']);
    expect(box.checked).toBe(true);
  });

  it('follows the bound list when it changes from outside', () => {
    fixture.componentInstance.services.set(['management']);
    fixture.detectChanges();
    expect(inputs().map((box) => box.checked)).toEqual([false, true, false, false]);
  });

  it('for an admin shows every card checked and disabled, with the note', () => {
    fixture.componentInstance.admin.set(true);
    fixture.detectChanges();
    expect(inputs().every((box) => box.checked && box.disabled)).toBe(true);
    expect(root().querySelectorAll('label.checked.disabled')).toHaveLength(4);
    expect(root().querySelector('.admin-note')?.textContent?.trim()).toBe(ADMIN_SERVICES_NOTE);
    expect(ADMIN_SERVICES_NOTE).toBe('Un administrador tiene todos los servicios');

    // Nothing changes on a click: the stored list stays as it was.
    card('management').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.services()).toEqual(['personal']);
    expect(input('management').checked).toBe(true);
  });

  it('has no admin note for a user', () => {
    expect(root().querySelector('.admin-note')).toBeNull();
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
