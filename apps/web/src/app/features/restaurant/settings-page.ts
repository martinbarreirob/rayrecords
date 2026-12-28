import { Component, computed, inject, signal } from '@angular/core';
import {
  DEFAULT_RESTAURANT_SETTINGS,
  MAX_PARTY_SIZE,
  servicesProblems,
  type RestaurantService,
  type RestaurantSettings,
  type RestaurantWeights,
} from '@rayrecords/shared';
import { firstValueFrom } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorMessage, apiErrorSummary } from '../../core/api/errors';
import { Icon } from '../../core/ui/icon';
import { PageHeader } from '../../core/ui/page-header';
import { SideMenu, type SideMenuSection } from '../../core/ui/side-menu';
import { TimeField } from '../../core/ui/time-field';
import { Toast } from '../../core/ui/toast';

type Section = 'services' | 'turns' | 'room' | 'planner';

const SECTIONS: readonly SideMenuSection<Section>[] = [
  { id: 'services', label: 'Servicios', icon: 'clock' },
  { id: 'turns', label: 'Duración de las mesas', icon: 'history' },
  { id: 'room', label: 'Sala y separaciones', icon: 'layout-grid' },
  { id: 'planner', label: 'Planificador', icon: 'wand' },
];

/** The numbers of the room section, with their limits and what each one means. */
export const ROOM_FIELDS: readonly {
  key:
    | 'joinGapM'
    | 'aisleMinM'
    | 'wallClearanceM'
    | 'accessibleAisleM'
    | 'm2PerDiner'
    | 'maxComboTables';
  label: string;
  unit: string;
  step: number;
  min: number;
  max: number;
  help: string;
}[] = [
  {
    key: 'aisleMinM',
    label: 'Pasillo entre sillas',
    unit: 'm',
    step: 0.05,
    min: 0,
    max: 5,
    help: 'Espacio libre mínimo entre las sillas de dos mesas. Por debajo, el plano avisa.',
  },
  {
    key: 'wallClearanceM',
    label: 'Separación de la pared',
    unit: 'm',
    step: 0.05,
    min: 0,
    max: 5,
    help: 'Espacio detrás de una silla que da a una pared o a un obstáculo.',
  },
  {
    key: 'accessibleAisleM',
    label: 'Paso accesible',
    unit: 'm',
    step: 0.05,
    min: 0,
    max: 5,
    help: 'Ancho que necesita una silla de ruedas para llegar a una mesa accesible (1,20 m por normativa).',
  },
  {
    key: 'joinGapM',
    label: 'Hueco para juntar',
    unit: 'm',
    step: 0.05,
    min: 0,
    max: 1,
    help: 'Dos mesas juntables a esta distancia o menos se consideran pegadas y forman una junta.',
  },
  {
    key: 'maxComboTables',
    label: 'Mesas por junta',
    unit: 'mesas',
    step: 1,
    min: 2,
    max: 4,
    help: 'Cuántas mesas puede juntar como mucho una combinación automática.',
  },
  {
    key: 'm2PerDiner',
    label: 'Superficie por comensal',
    unit: 'm²',
    step: 0.1,
    min: 0.1,
    max: 20,
    help: 'Aforo: el plano avisa si hay más plazas que superficie / este valor (1,5 m² en restaurantes, CTE DB-SI).',
  },
];

/** The planner's weights, in the order of the form, with what each one changes. */
export const WEIGHT_FIELDS: readonly {
  key: keyof RestaurantWeights;
  label: string;
  help: string;
}[] = [
  {
    key: 'waste',
    label: 'Sillas vacías',
    help: 'Coste por cada silla que queda libre en la mesa dada: más alto, mesas más justas.',
  },
  {
    key: 'join',
    label: 'Juntar mesas',
    help: 'Coste por cada mesa añadida a una junta: más alto, menos juntas.',
  },
  { key: 'zone', label: 'Zona distinta', help: 'Coste de no dar la zona que pidió la reserva.' },
  {
    key: 'special',
    label: 'Mesa especial',
    help: 'Coste de dar una mesa accesible o VIP a quien no la necesita: las reserva para quien sí.',
  },
  {
    key: 'move',
    label: 'Cambiar de mesa',
    help: 'Coste de cambiar la mesa que ya tenía una reserva: más alto, menos cambios al reasignar.',
  },
  {
    key: 'unseatedPerCover',
    label: 'Comensal sin mesa',
    help: 'Coste por comensal que se queda sin mesa. Muy por encima del resto: sentar a todos es lo primero.',
  },
];

/** A new service after the existing ones. */
export function newService(services: readonly RestaurantService[]): RestaurantService {
  const n = services.length + 1;
  let id = `servicio-${n}`;
  for (let k = n; services.some((s) => s.id === id); k++) id = `servicio-${k + 1}`;
  return {
    id,
    name: `Servicio ${n}`,
    start: '18:00',
    end: '19:30',
    lastSeating: '19:00',
    slotMinutes: 15,
  };
}

/**
 * «Ajustes» of the restaurant, laid out like «Formato de ticket»: a menu of sections on the left
 * (services, how long a table is kept, the room's clearances, the planner's weights) and the form
 * on the right. Saved explicitly with «Guardar», because a change of the services is checked as a
 * whole (no two may overlap).
 */
@Component({
  selector: 'app-settings-page',
  imports: [Icon, PageHeader, SideMenu, TimeField, Toast],
  host: { class: 'page' },
  styleUrl: './settings-page.scss',
  templateUrl: './settings-page.html',
})
export class SettingsPage {
  private readonly api = inject(ApiClient);

  protected readonly sections = SECTIONS;
  protected readonly roomFields = ROOM_FIELDS;
  protected readonly weightFields = WEIGHT_FIELDS;
  protected readonly maxParty = MAX_PARTY_SIZE;

  protected readonly section = signal<Section>('services');
  protected readonly saved = signal<RestaurantSettings>(DEFAULT_RESTAURANT_SETTINGS);
  protected readonly draft = signal<RestaurantSettings>(DEFAULT_RESTAURANT_SETTINGS);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly notice = signal('');

  protected readonly dirty = computed(
    () => JSON.stringify(this.draft()) !== JSON.stringify(this.saved()),
  );
  protected readonly problems = computed(() => servicesProblems(this.draft().services));
  protected readonly sectionLabel = computed(
    () => SECTIONS.find((s) => s.id === this.section())?.label ?? '',
  );

  constructor() {
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const settings = await firstValueFrom(this.api.restaurantSettings());
      this.saved.set(settings);
      this.draft.set(structuredClone(settings));
    } catch (error) {
      this.error.set(apiErrorMessage(error, 'No se han podido cargar los ajustes'));
    } finally {
      this.loading.set(false);
    }
  }

  protected problemFor(index: number): string {
    return this.problems()
      .filter((p) => p.path.startsWith(`services.${index}.`))
      .map((p) => p.message)
      .join(' · ');
  }

  protected patch(patch: Partial<RestaurantSettings>): void {
    this.draft.update((d) => ({ ...d, ...patch }));
  }

  protected setService(index: number, patch: Partial<RestaurantService>): void {
    this.draft.update((d) => ({
      ...d,
      // The id never changes: the reservations of the service point at it.
      services: d.services.map((s, i) => (i === index ? { ...s, ...patch } : s)),
    }));
  }

  protected setMaxCovers(index: number, value: string): void {
    const n = Math.floor(Number(value));
    this.draft.update((d) => ({
      ...d,
      services: d.services.map((s, i) => {
        if (i !== index) return s;
        const { maxCoversPerSlot: _, ...rest } = s;
        return value === '' || !Number.isFinite(n) || n < 1
          ? rest
          : { ...rest, maxCoversPerSlot: Math.min(2000, n) };
      }),
    }));
  }

  protected addService(): void {
    this.draft.update((d) => ({ ...d, services: [...d.services, newService(d.services)] }));
  }

  protected removeService(index: number): void {
    this.draft.update((d) => ({ ...d, services: d.services.filter((_, i) => i !== index) }));
  }

  /**
   * Fields holding text that is not a number (an emptied field reads as ''): the draft keeps the
   * previous value and the field shows as wrong until it is fixed.
   */
  protected readonly invalid = signal<ReadonlySet<string>>(new Set());

  /** The number typed in field `id`, or null (and the field marked wrong) when there is none. */
  private readNumber(id: string, value: string): number | null {
    const text = String(value).trim().replace(',', '.');
    const n = text === '' ? NaN : Number(text);
    const ok = Number.isFinite(n);
    this.invalid.update((set) => {
      if (ok === !set.has(id)) return set;
      const next = new Set(set);
      if (ok) next.delete(id);
      else next.add(id);
      return next;
    });
    return ok ? n : null;
  }

  protected setTurn(index: number, field: 'maxParty' | 'minutes', value: string): void {
    const read = this.readNumber(`turn-${field}-${index}`, value);
    if (read === null) return;
    const n = Math.floor(read);
    const limit = field === 'maxParty' ? [1, MAX_PARTY_SIZE] : [15, 600];
    this.draft.update((d) => ({
      ...d,
      turnMinutes: d.turnMinutes.map((t, i) =>
        i === index ? { ...t, [field]: Math.min(limit[1]!, Math.max(limit[0]!, n)) } : t,
      ),
    }));
  }

  protected addTurn(): void {
    this.draft.update((d) => {
      const largest = Math.max(0, ...d.turnMinutes.map((t) => t.maxParty));
      return {
        ...d,
        turnMinutes: [
          ...d.turnMinutes,
          { maxParty: Math.min(MAX_PARTY_SIZE, largest + 2), minutes: 150 },
        ],
      };
    });
  }

  protected removeTurn(index: number): void {
    this.draft.update((d) => ({ ...d, turnMinutes: d.turnMinutes.filter((_, i) => i !== index) }));
  }

  protected setNumber(
    key: (typeof ROOM_FIELDS)[number]['key'] | 'bufferMinutes',
    value: string,
    min: number,
    max: number,
  ): void {
    const n = this.readNumber(key, value);
    if (n === null) return;
    const clamped = Math.min(max, Math.max(min, n));
    this.patch({
      [key]: key === 'maxComboTables' || key === 'bufferMinutes' ? Math.round(clamped) : clamped,
    });
  }

  protected setWeight(key: keyof RestaurantWeights, value: string): void {
    const n = this.readNumber(`w-${key}`, value);
    if (n === null) return;
    const clamped =
      key === 'unseatedPerCover'
        ? Math.min(100_000, Math.max(1, n))
        : Math.min(1000, Math.max(0, n));
    this.draft.update((d) => ({ ...d, weights: { ...d.weights, [key]: clamped } }));
  }

  protected reset(): void {
    this.draft.set(structuredClone(this.saved()));
    this.error.set('');
    this.clearInvalid();
  }

  protected restoreDefaults(): void {
    this.draft.set(structuredClone(DEFAULT_RESTAURANT_SETTINGS) as RestaurantSettings);
    this.clearInvalid();
  }

  /**
   * Bumped to draw the form again: a field left empty still shows '' while the draft kept its
   * number, and binding the same number again would not write it back.
   */
  protected readonly formRun = signal(0);

  private clearInvalid(): void {
    if (this.invalid().size === 0) return;
    this.invalid.set(new Set());
    this.formRun.update((n) => n + 1);
  }

  async save(): Promise<void> {
    if (this.saving() || this.problems().length > 0 || this.invalid().size > 0) return;
    this.saving.set(true);
    this.error.set('');
    try {
      const turnMinutes = [...this.draft().turnMinutes].sort((a, b) => a.maxParty - b.maxParty);
      const saved = await firstValueFrom(
        this.api.saveRestaurantSettings({ ...this.draft(), turnMinutes }),
      );
      this.saved.set(saved);
      this.draft.set(structuredClone(saved));
      this.notice.set('Ajustes guardados.');
    } catch (error) {
      this.error.set(apiErrorSummary(error, 'No se han podido guardar los ajustes'));
    } finally {
      this.saving.set(false);
    }
  }
}
