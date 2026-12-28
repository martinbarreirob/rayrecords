import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import type { AuditEvent, AuditPage as Page } from '@rayrecords/shared';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ApiClient, type AuditFilters } from '../../core/api/api-client';
import { DateField } from '../../core/ui/date-field';
import { AuditPage, auditQuery } from './audit-page';
import { actorLabel, detailLines, targetLabel } from './audit-logic';

function event(id: string, overrides: Partial<AuditEvent> = {}): AuditEvent {
  return {
    id: id.repeat(24),
    at: '2026-12-09T08:00:00.000Z',
    action: 'user.update',
    actorId: 'a'.repeat(24),
    actorUsername: 'martin',
    targetId: '1'.repeat(24),
    targetUsername: 'ana',
    ip: '10.0.0.2',
    details: { fields: ['email', 'phone'] },
    ...overrides,
  };
}

describe('audit logic', () => {
  it('reads the details in Spanish', () => {
    expect(detailLines(event('1'))).toEqual(['Campos: correo, teléfono']);
    expect(
      detailLines(event('2', { action: 'user.role', details: { from: 'user', to: 'admin' } })),
    ).toEqual(['Antes: usuario', 'Ahora: administrador']);
    expect(
      detailLines(
        event('3', { action: 'user.services', details: { services: ['personal', 'restaurant'] } }),
      ),
    ).toEqual(['Servicios: Personal, Restauración']);
    expect(
      detailLines(
        event('3c', {
          action: 'user.services',
          details: { services: ['personal', 'management.sales', 'notes'] },
        }),
      ),
    ).toEqual(['Servicios: Personal, Gestión (Ventas), notes']);
    expect(
      detailLines(
        event('3b', { action: 'user.services', details: { services: ['personal', 'management'] } }),
      ),
    ).toEqual(['Servicios: Personal, Gestión']);
  });

  it('reads a view of the app as another user in Spanish', () => {
    expect(
      detailLines(
        event('6', {
          action: 'impersonation.start',
          details: { allowWrites: true, minutes: 60 },
        }),
      ),
    ).toEqual(['Cambios permitidos: sí', 'Minutos: 60']);
    expect(
      detailLines(
        event('7', {
          action: 'impersonation.write',
          details: { method: 'DELETE', route: '/api/lists/:id', httpStatus: 204 },
        }),
      ),
    ).toEqual(['Operación: borrar', 'Ruta: /api/lists/:id', 'Respuesta: 204']);
    expect(
      detailLines(event('8', { action: 'impersonation.end', details: { reason: 'expired' } })),
    ).toEqual(['Motivo: se acabó el tiempo']);
  });

  it('a failed sign-in of an unknown user has no actor; acting on oneself has no target', () => {
    const unknown = event('4', {
      action: 'login.failed',
      actorId: undefined,
      actorUsername: undefined,
      targetId: undefined,
      targetUsername: undefined,
    });
    expect(actorLabel(unknown)).toBe('—');
    expect(targetLabel(unknown)).toBe('');
    expect(targetLabel(event('5', { targetId: 'a'.repeat(24) }))).toBe('');
  });
});

describe('AuditPage', () => {
  function setup(pages: Page[]) {
    let call = 0;
    const api = {
      adminUsers: vi.fn(() => of([])),
      audit: vi.fn((_query: AuditFilters) => of(pages[Math.min(call++, pages.length - 1)]!)),
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: ApiClient, useValue: api }],
    });
    const fixture = TestBed.createComponent(AuditPage);
    fixture.detectChanges();
    return { fixture, api };
  }

  type Fixture = ComponentFixture<AuditPage>;
  const el = (fixture: Fixture) => fixture.nativeElement as HTMLElement;
  const rows = (fixture: Fixture) => el(fixture).querySelectorAll('tr.event');

  it('shows the newest events and brings older ones with «Cargar más»', () => {
    const { fixture, api } = setup([
      { events: [event('1'), event('2')], nextCursor: 'cursor-1' },
      { events: [event('3')] },
    ]);
    expect(rows(fixture)).toHaveLength(2);
    expect(el(fixture).textContent).toContain('Datos modificados');

    el(fixture).querySelector<HTMLButtonElement>('.load-more')!.click();
    fixture.detectChanges();
    expect(api.audit).toHaveBeenLastCalledWith({ before: 'cursor-1' });
    expect(rows(fixture)).toHaveLength(3);
    // The last page: no more to load.
    expect(el(fixture).querySelector('.load-more')).toBeNull();
  });

  it('filters by action and dates, starting again from the newest', () => {
    const { fixture, api } = setup([{ events: [event('1')] }]);
    // The filters float in a menu, drawn at the end of the page.
    el(fixture).querySelector<HTMLButtonElement>('app-filter-menu button')!.click();
    fixture.detectChanges();
    const action = document.querySelector<HTMLSelectElement>('#audit-action')!;
    action.value = 'login.failed';
    action.dispatchEvent(new Event('change'));
    const from = fixture.debugElement
      .queryAll(By.directive(DateField))
      .map((field) => field.componentInstance as DateField)
      .find((field) => field.inputId() === 'audit-from')!;
    from.value.set('2026-12-01');
    fixture.detectChanges();
    expect(api.audit).toHaveBeenLastCalledWith({ action: 'login.failed', from: '2026-12-01' });
  });

  it('?usuario= opens it filtered by that user', () => {
    const { fixture, api } = setup([{ events: [] }]);
    fixture.componentRef.setInput('usuario', '1'.repeat(24));
    fixture.detectChanges();
    expect(api.audit).toHaveBeenLastCalledWith({ userId: '1'.repeat(24) });
    expect(el(fixture).querySelector('.empty')?.textContent).toContain('No hay actividad');
  });

  it('auditQuery leaves out the empty filters', () => {
    expect(auditQuery({ userId: '', action: '', from: '', to: '2026-12-31' }, 'c')).toEqual({
      to: '2026-12-31',
      before: 'c',
    });
  });
});
