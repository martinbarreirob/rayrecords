import { Injectable, computed, effect, inject, signal } from '@angular/core';
import {
  DEFAULT_LIST_ALIASES,
  type CreateList,
  type Item,
  type List,
  type ListTile,
  type UpdateList,
} from '@rayrecords/shared';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { Observable } from 'rxjs';
import { EMPTY, Subject, catchError, concatMap, forkJoin, map, of, tap } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { AuthStore } from '../../core/auth/auth.store';
import { RefreshBus } from '../../core/refresh';
import { NoticeService } from '../../core/ui/notice.service';
import { sortByRecent } from './lists-logic';

/**
 * State of the lists, shared by the lists screen and the palette capture
 * (which needs each list's aliases to interpret `peli:`, `compra:`…).
 */
@Injectable({ providedIn: 'root' })
export class ListsStore {
  private readonly api = inject(ApiClient);
  private readonly notices = inject(NoticeService);
  private readonly bus = inject(RefreshBus);
  private readonly auth = inject(AuthStore);

  /**
   * Whether the user has the personal service (which holds the lists). Without it the API answers
   * 403 to every lists request, so the store asks nothing and holds no lists (the calendar and the
   * palette create it anyway).
   */
  readonly allowed = computed(() => this.auth.can('personal'));

  /** `null` while loading or if the API failed. */
  readonly lists = signal<List[] | null>(null);
  /** Archived lists; `null` until the archived view asks for them. */
  readonly archived = signal<List[] | null>(null);
  readonly failed = signal(false);
  /** Items per list (id → items), filled by `loadCounts()`: the tiles preview them. */
  readonly items = signal<Record<string, Item[]>>({});
  /** Item count per list (id → total). */
  readonly counts = computed(() =>
    Object.fromEntries(Object.entries(this.items()).map(([id, items]) => [id, items.length])),
  );
  /** The `updatedAt` each list had when its items were asked for. */
  private readonly fetched = new Map<string, string>();

  /**
   * The arrangement of the lists screen the user saved (empty: none, the screen lays the lists out
   * by itself); `null` until `loadLayout()` answers.
   */
  readonly layout = signal<ListTile[] | null>(null);
  /** Why the last save of the arrangement failed; `null` once one goes through. */
  readonly layoutError = signal<unknown>(null);
  private readonly layoutSaves = new Subject<ListTile[]>();

  /** Capture aliases of the lists; those of the presets while there is no data. */
  readonly aliases = computed(
    () =>
      this.lists()?.flatMap((list) => (list.captureAlias ? [list.captureAlias] : [])) ??
      DEFAULT_LIST_ALIASES,
  );

  constructor() {
    // One save at a time, in the order they were asked for: the last arrangement is the last written.
    this.layoutSaves
      .pipe(
        concatMap((tiles) =>
          this.api.saveListsLayout({ tiles }).pipe(
            tap(() => this.layoutError.set(null)),
            catchError((error: unknown) => {
              this.layoutError.set(error);
              return EMPTY;
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe();
    // Initial load and reload each time something changes data (e.g. a capture).
    // A change of services (read again on focus) loads or drops the lists too.
    effect(() => {
      this.bus.version();
      this.allowed();
      this.load();
    });
  }

  load(): void {
    this.failed.set(false);
    if (!this.allowed()) {
      this.lists.set([]);
      this.items.set({});
      return;
    }
    this.api.lists().subscribe({
      next: (lists) => this.lists.set(sortByRecent(lists)),
      error: () => this.failed.set(true),
    });
    // The archived ones are only fetched once the screen has asked for them.
    if (this.archived() !== null) this.loadArchived();
  }

  /** Fetches the arrangement of the lists screen; without it the automatic one is used. */
  loadLayout(): void {
    if (!this.allowed()) return;
    this.api.listsLayout().subscribe({
      next: (layout) => this.layout.set(layout.tiles),
      error: () => this.layout.update((current) => current ?? []),
    });
  }

  /** Saves the arrangement; the screen already shows it, so it is kept before the API answers. */
  saveLayout(tiles: ListTile[]): void {
    this.layout.set(tiles);
    this.layoutSaves.next(tiles);
  }

  /** Fetches the archived lists (the lists screen's archived view). */
  loadArchived(): void {
    if (!this.allowed()) return;
    this.api.archivedLists().subscribe({
      next: (lists) => this.archived.set(sortByRecent(lists)),
      error: () => this.failed.set(true),
    });
  }

  /**
   * Loads the items of each list, archived ones included (one request per list: there are few).
   * A list is only asked again when it changed: editing any of its items bumps its `updatedAt`, so
   * a refresh that touched one list costs one request, not one per list.
   */
  loadCounts(): void {
    if (!this.allowed()) return;
    const lists = [...(this.lists() ?? []), ...(this.archived() ?? [])];
    const known = new Set(lists.map((list) => list.id));
    for (const id of this.fetched.keys()) if (!known.has(id)) this.fetched.delete(id);
    this.items.update((all) => {
      const kept = Object.entries(all).filter(([id]) => known.has(id));
      return kept.length === Object.keys(all).length ? all : Object.fromEntries(kept);
    });

    const stale = lists.filter((list) => this.fetched.get(list.id) !== list.updatedAt);
    if (!stale.length) return;
    for (const list of stale) this.fetched.set(list.id, list.updatedAt);
    forkJoin(
      stale.map(({ id, updatedAt }) =>
        this.api.items(id).pipe(
          catchError(() => {
            // Asked again on the next refresh.
            this.fetched.delete(id);
            return of([] as Item[]);
          }),
          map((items) => ({ id, updatedAt, items })),
        ),
      ),
    ).subscribe((loaded) => {
      // An answer for a version of the list that has changed since is dropped: a newer one is coming.
      const fresh = loaded.filter(
        ({ id, updatedAt }) => known.has(id) && (this.fetched.get(id) ?? updatedAt) === updatedAt,
      );
      this.items.update((all) => ({
        ...all,
        ...Object.fromEntries(fresh.map(({ id, items }) => [id, items])),
      }));
    });
  }

  create(input: CreateList): Observable<List> {
    return this.api.createList(input).pipe(
      tap((list) => {
        this.lists.update((lists) => sortByRecent([...(lists ?? []), list]));
        this.notices.done(`Lista «${list.name}» creada.`);
      }),
    );
  }

  /** Saves changes to the list; it becomes the most recently edited. */
  update(list: List, input: UpdateList): Observable<List> {
    return this.api.updateList(list.id, input).pipe(
      tap((saved) => {
        this.lists.update(
          (lists) => lists && sortByRecent(lists.map((l) => (l.id === saved.id ? saved : l))),
        );
        this.notices.done(`Lista «${saved.name}» guardada.`);
      }),
    );
  }

  archive(list: List): Observable<List> {
    return this.api.updateList(list.id, { archived: true }).pipe(
      tap((saved) => {
        this.lists.update((lists) => lists?.filter((l) => l.id !== list.id) ?? null);
        this.archived.update((all) => all && sortByRecent([...all, saved]));
        this.notices.done(`Lista «${saved.name}» archivada.`);
      }),
    );
  }

  /** Brings an archived list back to the active ones. */
  unarchive(list: List): Observable<List> {
    return this.api.updateList(list.id, { archived: false }).pipe(
      tap((saved) => {
        this.archived.update((all) => all?.filter((l) => l.id !== list.id) ?? null);
        this.lists.update((lists) => sortByRecent([...(lists ?? []), saved]));
        this.notices.done(`Lista «${saved.name}» recuperada.`);
      }),
    );
  }

  /** Deletes the list with its items, archived or not. */
  remove(list: List): Observable<void> {
    return this.api.deleteList(list.id).pipe(
      tap(() => {
        this.lists.update((lists) => lists?.filter((l) => l.id !== list.id) ?? null);
        this.archived.update((all) => all?.filter((l) => l.id !== list.id) ?? null);
        this.fetched.delete(list.id);
        this.items.update(({ [list.id]: _gone, ...rest }) => rest);
        this.notices.done(`Lista «${list.name}» eliminada.`);
      }),
    );
  }
}
