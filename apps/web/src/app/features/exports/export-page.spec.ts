import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ExportPreview, ExportRequest, SectionId } from '@rayrecords/shared';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClient } from '../../core/api/api-client';
import { AuthStore } from '../../core/auth/auth.store';
import { providePrimeNgTheme } from '../../core/theme/provide-primeng';
import { ExportPage } from './export-page';

const sales: ExportPreview['services'][number] = {
  service: 'management',
  figures: [
    { label: 'Cierres', kind: 'int', value: 30 },
    { label: 'Ventas', kind: 'money', value: 123456 },
  ],
  checks: [
    {
      label: 'Cierres y tickets',
      ok: false,
      detail:
        'Los cierres suman 1.222,46 € y los tickets 1.234,56 €: 12,10 € son tickets aún sin cerrar.',
    },
  ],
  blocks: [
    {
      id: 'management.vat',
      columns: [
        { label: 'Día', kind: 'date' },
        { label: 'Tipo', kind: 'text' },
        { label: 'Total', kind: 'money' },
      ],
      rows: [['02/11/2026', '21 %', 2420]],
      rowCount: 31,
      footer: [['Total periodo', null, 75020]],
    },
  ],
};

const appointments: ExportPreview['services'][number] = {
  service: 'appointments',
  figures: [{ label: 'Citas', kind: 'int', value: 12 }],
  checks: [],
  blocks: [{ id: 'appointments.list', columns: [], rows: [], rowCount: 0, footer: [] }],
};

describe('ExportPage', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  function setup(sections: SectionId[] = ['management.exports'], services = [sales]) {
    const api = {
      exportPreview: vi.fn((_request: ExportRequest) => of({ services })),
      exportFile: vi.fn((_request: ExportRequest) => of(new Blob(['x']))),
    };
    TestBed.configureTestingModule({
      providers: [provideRouter([]), providePrimeNgTheme(), { provide: ApiClient, useValue: api }],
    });
    TestBed.inject(AuthStore).user.set({
      id: 'a'.repeat(24),
      username: 'martin',
      theme: 'system',
      contrast: false,
      role: 'user',
      services: [],
      sections,
      mustChangePassword: false,
    });
    const fixture = TestBed.createComponent(ExportPage);
    fixture.detectChanges();
    return { fixture, api };
  }

  type Fixture = ComponentFixture<ExportPage>;
  const el = (fixture: Fixture) => fixture.nativeElement as HTMLElement;
  const text = (node: Element | null | undefined) =>
    node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const checkbox = (fixture: Fixture, label: string) =>
    [...el(fixture).querySelectorAll<HTMLLabelElement>('label')]
      .find((node) => node.textContent?.includes(label))!
      .querySelector('input')!;
  const button = (fixture: Fixture, label: string) =>
    [...el(fixture).querySelectorAll<HTMLButtonElement>('button')].find(
      (node) => text(node) === label,
    )!;

  it('lists the blocks of the only service and previews the default ones for last month', () => {
    const { fixture, api } = setup();
    const labels = [...el(fixture).querySelectorAll('.kind strong')].map(text);
    expect(labels).toEqual([
      'Cierres de caja',
      'Resumen de ventas por IVA',
      'Facturas emitidas',
      'Detalle de tickets',
    ]);
    expect([...el(fixture).querySelectorAll('legend')].map(text)).toEqual(['Qué incluir']);
    const request = api.exportPreview.mock.calls.at(-1)![0];
    expect(request).toMatchObject({
      blocks: ['management.closes', 'management.vat', 'management.invoices'],
      invoicesInSummary: false,
    });
    expect(request.from.endsWith('-01')).toBe(true);
    expect(request.formats).toBeUndefined();
  });

  it('joins the services the user exports, each with its blocks and its figures', () => {
    const { fixture, api } = setup(
      ['management.exports', 'appointments.exports'],
      [sales, appointments],
    );
    const root = el(fixture);
    expect([...root.querySelectorAll('legend')].map(text)).toEqual([
      'Qué incluir de Gestión',
      'Qué incluir de Citas',
    ]);
    expect(api.exportPreview.mock.calls.at(-1)![0].blocks).toEqual([
      'management.closes',
      'management.vat',
      'management.invoices',
      'appointments.list',
      'appointments.services',
    ]);
    const parts = [...root.querySelectorAll('.service')];
    expect(parts.map((part) => text(part.querySelector('h3')))).toEqual(['Gestión', 'Citas']);
    expect(text(parts[1]!.querySelector('.stat-strip'))).toBe('Citas12');
    expect(text(root.querySelector('.preview-foot .muted'))).toMatch(/^negocio-/);
  });

  it('shows the figures, the checks and the first rows with how many are left', () => {
    const { fixture } = setup();
    const root = el(fixture);
    expect(text(root.querySelector('.stat-strip'))).toContain('Ventas');
    expect(text(root.querySelector('.checks'))).toContain('Revisar · Cierres y tickets.');
    expect(root.querySelector('.checks .state-dot.success')).toBeNull();
    const block = root.querySelector('.block')!;
    expect(text(block.querySelector('h4'))).toBe('Resumen de ventas por IVA 31 filas');
    expect(text(block.querySelector('.more'))).toBe('… 30 filas más');
  });

  it('asks again, once, when a block and its option change, and remembers the choice', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { fixture, api } = setup();
    checkbox(fixture, 'Detalle de tickets').click();
    fixture.detectChanges();
    checkbox(fixture, 'Incluir las facturas en el resumen').click();
    fixture.detectChanges();
    vi.runAllTimers();
    vi.useRealTimers();
    expect(api.exportPreview).toHaveBeenCalledTimes(2);
    expect(api.exportPreview.mock.calls.at(-1)![0]).toMatchObject({
      blocks: ['management.closes', 'management.vat', 'management.invoices', 'management.tickets'],
      invoicesInSummary: true,
    });
    const stored = JSON.parse(localStorage.getItem('rayrecords.exports')!);
    expect(stored.blocks).toContain('management.tickets');
    expect(stored.invoicesInSummary).toBe(true);
  });

  it('keeps what was picked when the session is closed on it', () => {
    const { fixture } = setup();
    checkbox(fixture, 'Detalle de tickets').click();
    fixture.detectChanges();
    TestBed.inject(AuthStore).user.set(null);
    fixture.detectChanges();
    const stored = JSON.parse(localStorage.getItem('rayrecords.exports')!);
    expect(stored.blocks).toContain('management.tickets');
  });

  it('names the file by the packaging rule and downloads with the formats picked', () => {
    // The download: a link to the blob, clicked; caught here instead of leaving the page.
    const saved: string[] = [];
    URL.createObjectURL = vi.fn(() => 'blob:test');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
    const { fixture, api } = setup();
    const name = () => text(el(fixture).querySelector('.preview-foot .muted'));
    expect(name()).toMatch(/^gestion-\d{4}-\d{2}\.xlsx$/);

    button(fixture, 'PDF').click();
    fixture.detectChanges();
    expect(name()).toMatch(/^gestion-\d{4}-\d{2}\.zip$/);

    // The last format cannot be turned off.
    button(fixture, 'Excel').click();
    button(fixture, 'PDF').click();
    fixture.detectChanges();
    expect(name()).toMatch(/\.pdf$/);

    button(fixture, 'Descargar').click();
    expect(api.exportFile).toHaveBeenCalledWith(
      expect.objectContaining({ formats: ['pdf'], splitByMonth: false }),
    );
    expect(saved).toEqual([name()]);
  });

  it('offers a file per month only when the period spans several', () => {
    const { fixture } = setup();
    expect(el(fixture).textContent).not.toContain('Un archivo por mes');
    button(fixture, 'Trimestre').click();
    fixture.detectChanges();
    expect(el(fixture).textContent).toContain('Un archivo por mes');
  });
});
