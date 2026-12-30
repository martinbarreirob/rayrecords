import { gone, modal } from '../../core/ui/modal.testing';
import { HttpErrorResponse } from '@angular/common/http';
import { DeferBlockState, TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { PlanInput } from '@rayrecords/shared';
import { of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClient } from '../../core/api/api-client';
import { providePrimeNgTheme } from '../../core/theme/provide-primeng';
import { PlanEditorStore } from './plan-editor.store';
import { PlanPage } from './plan-page';
import { plan, SETTINGS } from './restaurant-testing';
import { unsavedChangesGuard } from './unsaved-changes.guard';

const A = 'a'.repeat(24);
const B = 'b'.repeat(24);

/** The plan editor page has no component test of its own; these cover the keyboard and flows. */
describe('tester: PlanPage', () => {
  afterEach(() => vi.restoreAllMocks());

  function setup(api: Partial<Record<keyof ApiClient, unknown>> = {}) {
    const calls = {
      saveRestaurantPlan: vi.fn((id: string, input: PlanInput) =>
        of({ ...plan(id), ...input, isDefault: id === A }),
      ),
      deleteRestaurantPlan: vi.fn(() => of(undefined)),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        providePrimeNgTheme(),
        {
          provide: ApiClient,
          useValue: {
            restaurantPlans: () => of([plan(A), plan(B, { name: 'Terraza', isDefault: false })]),
            restaurantSettings: () => of(SETTINGS),
            ...calls,
            ...api,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(PlanPage);
    const store = fixture.debugElement.injector.get(PlanEditorStore);
    return { fixture, store, calls };
  }

  async function settle(fixture: ComponentFixture<unknown>) {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const key = (target: EventTarget, k: string, extra: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', {
      key: k,
      bubbles: true,
      cancelable: true,
      ...extra,
    });
    target.dispatchEvent(event);
    return event;
  };

  it('Delete in a property field edits the field, not the plan; on the page it deletes', async () => {
    const { fixture, store } = setup();
    await settle(fixture);
    store.selectMany(['t1']);
    await settle(fixture);
    const label = document.body.querySelector<HTMLInputElement>('#p-label')!;
    expect(label).not.toBeNull();
    key(label, 'Delete');
    key(label, 'Backspace');
    key(label, 'r');
    key(label, 'ArrowLeft');
    expect(store.plan()!.tables).toHaveLength(3);
    expect(store.plan()!.tables[0]).toMatchObject({ x: 2, y: 2, rotation: 0 });
    key(document.body, 'Delete');
    expect(store.plan()!.tables).toHaveLength(2);
    // Ctrl+Z from the page brings it back.
    key(document.body, 'z', { ctrlKey: true });
    expect(store.plan()!.tables).toHaveLength(3);
    fixture.destroy();
  });

  it('arrows nudge 5 cm (Shift 50 cm), R turns 15°, Ctrl+D duplicates with a new label', async () => {
    const { fixture, store } = setup();
    await settle(fixture);
    store.selectMany(['t2']);
    key(document.body, 'ArrowRight');
    key(document.body, 'ArrowDown', { shiftKey: true });
    expect(store.plan()!.tables[1]).toMatchObject({ x: 5.05, y: 2.5 });
    key(document.body, 'r');
    expect(store.plan()!.tables[1]!.rotation).toBe(15);
    key(document.body, 'd', { ctrlKey: true });
    expect(store.plan()!.tables).toHaveLength(4);
    expect(store.plan()!.tables[3]!.label).toBe('4');
    fixture.destroy();
  });

  it('Ctrl+S saves even from a field, and does nothing when there is nothing to save', async () => {
    const { fixture, store, calls } = setup();
    await settle(fixture);
    key(document.body, 's', { ctrlKey: true });
    expect(calls.saveRestaurantPlan).not.toHaveBeenCalled();
    store.updateRoom({ chairsInventory: 30 });
    await settle(fixture);
    // The room's fields live in the «Sala» sheet.
    document.body.querySelector<HTMLButtonElement>('[data-sheet="room"]')!.click();
    await settle(fixture);
    const field = document.body.querySelector<HTMLInputElement>('#r-chairs')!;
    expect(field).not.toBeNull();
    const event = key(field, 's', { ctrlKey: true });
    expect(event.defaultPrevented).toBe(true);
    await settle(fixture);
    expect(calls.saveRestaurantPlan).toHaveBeenCalledTimes(1);
    expect(store.dirty()).toBe(false);
    fixture.destroy();
  });

  /** Presses a button of the question on screen. */
  async function answer(fixture: ReturnType<typeof setup>['fixture'], text: string) {
    await settle(fixture);
    [...modal('Hay cambios sin guardar')!.querySelectorAll('button')]
      .find((button) => button.textContent?.trim() === text)!
      .click();
    await gone(fixture);
  }

  /** The question is drawn when the browser is idle. */
  async function drawQuestions(fixture: ReturnType<typeof setup>['fixture']) {
    for (const later of await fixture.getDeferBlocks())
      await later.render(DeferBlockState.Complete);
  }

  it('switching plan with unsaved changes asks, and staying keeps the edits', async () => {
    const { fixture, store } = setup();
    await settle(fixture);
    await drawQuestions(fixture);
    store.updateRoom({ chairsInventory: 30 });
    void fixture.componentInstance['switchPlan'](B);
    await answer(fixture, 'Seguir editando');
    expect(store.currentId()).toBe(A);
    expect(store.plan()!.chairsInventory).toBe(30);
    void fixture.componentInstance['switchPlan'](B);
    await answer(fixture, 'Descartar los cambios');
    expect(store.currentId()).toBe(B);
    expect(store.dirty()).toBe(false);
    fixture.destroy();
  });

  it('the route guard and the tab close ask only with unsaved changes', async () => {
    const { fixture, store } = setup();
    await settle(fixture);
    await drawQuestions(fixture);
    const page = fixture.componentInstance;
    const run = () =>
      TestBed.runInInjectionContext(() => unsavedChangesGuard(page, null!, null!, null!));
    expect(run()).toBe(true);
    store.updateRoom({ chairsInventory: 30 });
    const leaves = run();
    await answer(fixture, 'Seguir editando');
    expect(await leaves).toBe(false);
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    fixture.destroy();
  });

  it('deleting a plan the server refuses (409 last_plan) keeps it and says why', async () => {
    const lastPlan = new HttpErrorResponse({
      status: 409,
      error: { error: { code: 'last_plan', message: 'No se puede eliminar el último plano' } },
    });
    const { fixture, store } = setup({ deleteRestaurantPlan: () => throwError(() => lastPlan) });
    await settle(fixture);
    // The confirmation is drawn when the browser is idle.
    for (const later of await fixture.getDeferBlocks())
      await later.render(DeferBlockState.Complete);
    fixture.componentInstance['confirmDelete']();
    await settle(fixture);
    const accept = [...document.body.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === 'Eliminar',
    )!;
    accept.click();
    await settle(fixture);
    await settle(fixture);
    expect(store.currentId()).toBe(A);
    expect(document.body.textContent).toContain('No se puede eliminar el último plano');
    fixture.destroy();
  });

  it('with no plan yet it offers to create one', async () => {
    const { fixture } = setup({ restaurantPlans: () => of([]) });
    await settle(fixture);
    await settle(fixture);
    expect(document.body.textContent).toContain('Todavía no hay ningún plano de la sala.');
    expect(
      [...document.body.querySelectorAll('button')].some((b) =>
        b.textContent?.includes('Crear plano'),
      ),
    ).toBe(true);
    fixture.destroy();
  });

  const popover = () => document.body.querySelector<HTMLElement>('.popover');

  it('selecting a table opens its popover with the essentials; Escape closes it, then clears', async () => {
    const { fixture, store } = setup();
    await settle(fixture);
    expect(popover()).toBeNull();
    store.selectMany(['t2']);
    await settle(fixture);
    expect(popover()!.querySelector('h2')!.textContent).toContain('Mesa 2');
    for (const id of ['#p-label', '#p-seats']) expect(popover()!.querySelector(id)).not.toBeNull();
    const shapes = [...popover()!.querySelectorAll('[aria-label="Forma"] button')];
    expect(shapes.map((b) => b.textContent?.trim())).toEqual([
      'Redonda',
      'Cuadrada',
      'Rectangular',
    ]);
    expect(shapes[1]!.getAttribute('aria-pressed')).toBe('true');
    for (const label of ['Girar', 'Duplicar', 'Eliminar', 'Cerrar']) {
      expect(popover()!.querySelector('[aria-label="' + label + '"]')).not.toBeNull();
    }
    // Escape from a field of the popover closes it; the table stays selected and keeps the keys.
    key(popover()!.querySelector('#p-label')!, 'Escape');
    await settle(fixture);
    expect(popover()).toBeNull();
    expect(store.selection()).toEqual(['t2']);
    key(document.body, 'ArrowRight');
    expect(store.plan()!.tables[1]!.x).toBe(5.05);
    // A second Escape clears the selection.
    key(document.body, 'Escape');
    expect(store.selection()).toEqual([]);
    fixture.destroy();
  });

  it('a press on the empty floor closes the popover; a click on the table brings it back', async () => {
    const { fixture, store } = setup();
    await settle(fixture);
    store.selectMany(['t1']);
    await settle(fixture);
    expect(popover()).not.toBeNull();
    const svg = document.body.querySelector('app-plan-canvas svg')!;
    svg.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }),
    );
    await settle(fixture);
    expect(store.selection()).toEqual([]);
    expect(popover()).toBeNull();
    const t1 = document.body.querySelector('[data-table="t1"]')!;
    t1.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }),
    );
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    await settle(fixture);
    expect(store.selection()).toEqual(['t1']);
    expect(popover()!.textContent).toContain('Mesa 1');
    fixture.destroy();
  });

  it('«Más opciones» shows covers, priority and the checks, and edits them', async () => {
    const { fixture, store } = setup();
    await settle(fixture);
    store.selectMany(['t1']);
    await settle(fixture);
    expect(popover()!.querySelector('#p-min')).toBeNull();
    const more = [...popover()!.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Más opciones'),
    )!;
    expect(more.getAttribute('aria-expanded')).toBe('false');
    more.click();
    await settle(fixture);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    expect(more.textContent).toContain('Menos opciones');
    for (const id of ['#p-min', '#p-max', '#p-priority', '#p-width', '#p-depth', '#p-rot']) {
      expect(popover()!.querySelector(id)).not.toBeNull();
    }
    const checks = [...popover()!.querySelectorAll('.checks label')].map((l) =>
      l.textContent?.trim(),
    );
    expect(checks).toEqual(['Se puede juntar', 'Se puede mover', 'Accesible', 'VIP']);
    const vip = popover()!.querySelectorAll<HTMLInputElement>('.checks input')[3]!;
    vip.checked = true;
    vip.dispatchEvent(new Event('change'));
    expect(store.plan()!.tables[0]!.vip).toBe(true);
    fixture.destroy();
  });

  it('the shape buttons and the quick actions of the popover change the table', async () => {
    const { fixture, store } = setup();
    await settle(fixture);
    store.selectMany(['t1']);
    await settle(fixture);
    const button = (label: string) =>
      popover()!.querySelector<HTMLButtonElement>('[aria-label="' + label + '"]')!;
    button('Girar').click();
    expect(store.plan()!.tables[0]!.rotation).toBe(15);
    [...popover()!.querySelectorAll<HTMLButtonElement>('[aria-label="Forma"] button')][0]!.click();
    await settle(fixture);
    expect(store.plan()!.tables[0]!.shape).toBe('round');
    // A round table does not turn.
    expect(popover()!.querySelector('[aria-label="Girar"]')).toBeNull();
    button('Duplicar').click();
    await settle(fixture);
    expect(store.plan()!.tables).toHaveLength(4);
    expect(popover()!.textContent).toContain('Mesa 4');
    button('Eliminar').click();
    await settle(fixture);
    expect(store.plan()!.tables).toHaveLength(3);
    expect(popover()).toBeNull();
    fixture.destroy();
  });

  it('the toolbar adds a table from its size menu, undoes and redoes', async () => {
    const { fixture, store } = setup();
    await settle(fixture);
    await settle(fixture);
    const tool = document.body.querySelector<HTMLButtonElement>('[data-menu="rect"]')!;
    expect(tool.getAttribute('aria-expanded')).toBe('false');
    tool.click();
    await settle(fixture);
    const items = [...document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    expect(items.map((b) => b.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'Rectangular 4 1,2 × 0,8 m',
      'Rectangular 6 1,6 × 0,8 m',
      'Rectangular 8 2,2 × 0,9 m',
    ]);
    // Escape closes the menu without touching the plan.
    key(items[0]!, 'Escape');
    await settle(fixture);
    expect(document.body.querySelector('[role="menu"]')).toBeNull();
    tool.click();
    await settle(fixture);
    document.body.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')[1]!.click();
    await settle(fixture);
    expect(store.plan()!.tables).toHaveLength(4);
    expect(store.plan()!.tables[3]).toMatchObject({ shape: 'rect', seats: 6, widthM: 1.6 });
    expect(store.selection()).toEqual([store.plan()!.tables[3]!.id]);
    expect(document.body.querySelector('[role="menu"]')).toBeNull();
    expect(popover()).not.toBeNull();
    const toolbar = document.body.querySelector('[role="toolbar"]')!;
    toolbar.querySelector<HTMLButtonElement>('[aria-label="Deshacer"]')!.click();
    expect(store.plan()!.tables).toHaveLength(3);
    await settle(fixture);
    toolbar.querySelector<HTMLButtonElement>('[aria-label="Rehacer"]')!.click();
    expect(store.plan()!.tables).toHaveLength(4);
    fixture.destroy();
  });

  it('the toolbar arrow walks the tables; Enter on a table moves into its popover', async () => {
    const { fixture, store } = setup();
    await settle(fixture);
    await settle(fixture);
    const next = document.body.querySelector<HTMLButtonElement>(
      '[aria-label="Seleccionar la mesa siguiente"]',
    )!;
    next.click();
    expect(store.selection()).toEqual(['t1']);
    next.click();
    expect(store.selection()).toEqual(['t2']);
    await settle(fixture);
    const t2 = document.body.querySelector('[data-table="t2"]')!;
    const enter = key(t2, 'Enter');
    expect(enter.defaultPrevented).toBe(true);
    expect(document.activeElement?.id).toBe('p-label');
    fixture.destroy();
  });

  it('combinations and warnings open as sheets from the corner pills', async () => {
    const { fixture, store } = setup();
    await settle(fixture);
    // Two tables overlapping: an error that blocks the save.
    store.updateTable('t3', { x: 2.2, y: 2.1 });
    await settle(fixture);
    const pill = document.body.querySelector<HTMLButtonElement>('[data-sheet="issues"]')!;
    expect(pill.classList).toContain('danger');
    pill.click();
    await settle(fixture);
    expect(pill.getAttribute('aria-expanded')).toBe('true');
    const sheet = document.body.querySelector<HTMLElement>('#plan-sheet')!;
    expect(sheet.querySelector('h2')!.textContent).toBe('Avisos');
    sheet.querySelector<HTMLButtonElement>('.issue.error')!.click();
    await settle(fixture);
    expect(store.selection().length).toBeGreaterThan(0);
    // Escape inside the sheet closes it and gives the focus back to its pill.
    key(sheet.querySelector('button')!, 'Escape');
    await settle(fixture);
    expect(document.body.querySelector('#plan-sheet')).toBeNull();
    expect(document.activeElement).toBe(pill);
    document.body.querySelector<HTMLButtonElement>('[data-sheet="combos"]')!.click();
    await settle(fixture);
    expect(document.body.querySelector('#plan-sheet h2')!.textContent).toBe('Juntas');
    fixture.destroy();
  });
});
