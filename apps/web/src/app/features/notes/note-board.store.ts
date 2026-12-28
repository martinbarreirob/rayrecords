import { Injectable, computed, inject, signal } from '@angular/core';
import {
  NOTE_CARD_WIDTH,
  clampCoord,
  isVisible,
  stackOrder,
  toAbsolute,
  type CreateNoteCard,
  type CreateNoteGroup,
  type List,
  type MoveNoteCards,
  type NoteCard,
  type NoteGroup,
  type Placement,
  type Point,
  type UpdateNoteCard,
  type UpdateNoteGroup,
} from '@rayrecords/shared';
import { Observable, tap } from 'rxjs';
import { ApiClient } from '../../core/api/api-client';
import { apiErrorMessage } from '../../core/api/errors';
import { mergeFinished, removedNotice } from './note-board.logic';

/** How many changes can be undone. */
const UNDO_DEPTH = 30;
/** Maximum cards accepted by one batch move request. */
const MOVE_BATCH = 200;

/**
 * State of the notes canvas. Actions are optimistic: the screen shows the change at once and, if the
 * server rejects it, the canvas is reloaded so nothing false is shown.
 * Deleting, moving and grouping can be undone (`undo`); the visible notice only appears for destructive actions.
 */
@Injectable()
export class NoteBoardStore {
  private readonly api = inject(ApiClient);
  private readonly undoStack: (() => void)[] = [];

  /** Text of the «… · Deshacer» notice; `null` when there is nothing to offer. */
  readonly undoNotice = signal<string | null>(null);

  readonly cards = signal<NoteCard[]>([]);
  readonly groups = signal<NoteGroup[]>([]);
  /** The lists a note can belong to; empty while they load, or when the user has none. */
  readonly lists = signal<List[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  /** Screen clock: as it advances, cards done more than 24 h ago disappear on their own. */
  readonly now = signal(Date.now());
  /** Done more than 24 h ago; `null` until the «Terminadas» view is requested. */
  readonly doneOld = signal<NoteCard[] | null>(null);

  /** The same list while no card comes, goes or changes, so the clock alone redraws nothing. */
  readonly visibleCards = computed(
    () => this.cards().filter((card) => isVisible(card.doneAt, this.now())),
    { equal: (a, b) => a.length === b.length && a.every((card, i) => card === b[i]) },
  );
  /** There is nothing on the canvas. */
  readonly empty = computed(() => this.visibleCards().length === 0 && this.groups().length === 0);
  /** Finished: done more than 24 h ago (those from the server and those that just expired here). */
  readonly finished = computed(() => mergeFinished(this.cards(), this.doneOld(), this.now()));
  readonly looseCards = computed(() => this.visibleCards().filter((card) => card.groupId === null));
  readonly cardsByGroup = computed(() => {
    const map = new Map<string, NoteCard[]>();
    for (const card of this.visibleCards()) {
      if (card.groupId === null) continue;
      const list = map.get(card.groupId) ?? [];
      list.push(card);
      map.set(card.groupId, list);
    }
    // Inside a group they are stacked, in stack order.
    for (const [id, list] of map) map.set(id, stackOrder(list));
    return map;
  });
  private readonly listById = computed(() => new Map(this.lists().map((list) => [list.id, list])));

  /** The list of a note, if it belongs to one. */
  listOf(card: Pick<NoteCard, 'listId'>): List | undefined {
    return card.listId === undefined ? undefined : this.listById().get(card.listId);
  }

  cardsIn(groupId: string): NoteCard[] {
    return this.cardsByGroup().get(groupId) ?? [];
  }

  tick(): void {
    this.now.set(Date.now());
  }

  // ---------- Undo ----------

  /** Stores how to revert a change; with `notice`, «Deshacer» is also offered on screen. */
  record(run: () => void, notice: string | null = null): void {
    this.undoStack.push(run);
    if (this.undoStack.length > UNDO_DEPTH) this.undoStack.shift();
    this.undoNotice.set(notice);
  }

  /** Reverts the last recorded change. Returns `false` if there was nothing to undo. */
  undo(): boolean {
    const run = this.undoStack.pop();
    this.undoNotice.set(null);
    run?.();
    return run !== undefined;
  }

  load(keepError = false): void {
    this.api.noteBoard().subscribe({
      next: (board) => {
        this.cards.set(board.cards);
        this.groups.set(board.groups);
        this.loading.set(false);
        if (!keepError) this.error.set('');
      },
      error: (error: unknown) => {
        this.error.set(apiErrorMessage(error, 'No se pudieron cargar las notas'));
        this.loading.set(false);
      },
    });
  }

  /** Without them (no access, no network) the notes still work, with no list to choose. */
  loadLists(): void {
    this.api.lists().subscribe({ next: (lists) => this.lists.set(lists), error: () => undefined });
  }

  /** Server rejected an optimistic change: warn, reload the real state, keep the notice. */
  private fail(error: unknown, fallback: string): void {
    this.error.set(apiErrorMessage(error, fallback));
    this.load(true);
  }

  private replaceCard(card: NoteCard): void {
    this.cards.update((list) => list.map((c) => (c.id === card.id ? card : c)));
  }

  createFailed(error: unknown): void {
    this.error.set(apiErrorMessage(error, 'No se pudo crear la nota'));
  }

  createCard(input: CreateNoteCard): Observable<NoteCard> {
    return this.api
      .createNoteCard(input)
      .pipe(tap({ next: (card) => this.cards.update((list) => [...list, card]) }));
  }

  /** Applies the change locally and sends it; if it fails, reloads. */
  patchCard(id: string, patch: UpdateNoteCard): void {
    const { done, listId, itemId, ...fields } = patch;
    this.cards.update((list) =>
      list.map((card) => {
        if (card.id !== id) return card;
        const next = { ...card, ...fields };
        if (done !== undefined)
          next.doneAt = done ? (card.doneAt ?? new Date().toISOString()) : null;
        if (listId) next.listId = listId;
        if (listId === null) {
          delete next.listId;
          delete next.itemId;
        }
        return next;
      }),
    );
    this.api.updateNoteCard(id, patch).subscribe({
      next: (card) => this.replaceCard(card),
      error: (error: unknown) => this.fail(error, 'No se pudo guardar la nota'),
    });
  }

  /** Marks notes as done or reopens them, undoable. */
  setDone(cards: readonly NoteCard[], done: boolean): void {
    const changed = cards.filter((card) => (card.doneAt !== null) !== done);
    if (changed.length === 0) return;
    for (const card of changed) this.patchCard(card.id, { done });
    this.record(() => changed.forEach((card) => this.patchCard(card.id, { done: !done })));
  }

  /** Saves what was changed in a note, in one request; finishing or taking it off its list can be undone. */
  edit(card: NoteCard, patch: UpdateNoteCard): void {
    this.patchCard(card.id, patch);
    const untied = patch.listId === null ? card.itemId : undefined;
    const back: UpdateNoteCard = {
      ...(patch.done !== undefined && { done: !patch.done }),
      ...(untied && { itemId: untied }),
    };
    if (Object.keys(back).length === 0) return;
    const name = this.listOf(card)?.name;
    this.record(
      () => this.patchCard(card.id, back),
      untied ? `Fuera de la lista; su entrada sigue en ${name ? `«${name}»` : 'ella'}` : null,
    );
  }

  /**
   * Moves cards (and changes their group if given). With `undo` it records how to put them back;
   * `then` is called once the server has confirmed the change.
   */
  moveCards(input: MoveNoteCards, options: { undo?: boolean; then?: () => void } = {}): void {
    const byId = new Map(input.moves.map((m) => [m.id, m]));
    if (options.undo) {
      const before = this.cards()
        .filter((card) => byId.has(card.id))
        .map((card) => ({ id: card.id, x: card.x, y: card.y, groupId: card.groupId }));
      if (before.length > 0) this.record(() => this.moveCards({ moves: before }));
    }
    this.cards.update((list) =>
      list.map((card) => {
        const move = byId.get(card.id);
        if (!move) return card;
        return {
          ...card,
          x: move.x,
          y: move.y,
          ...(move.groupId !== undefined && { groupId: move.groupId }),
        };
      }),
    );
    this.api.moveNoteCards(input).subscribe({
      next: (cards) => {
        cards.forEach((card) => this.replaceCard(card));
        options.then?.();
      },
      error: (error: unknown) => this.fail(error, 'No se pudieron mover las notas'),
    });
  }

  /**
   * Leaves loose cards and groups at the given places as ONE undoable operation; a card that was in
   * a group comes out of it. Only what really changes is sent. Returns `false` if nothing did.
   */
  place(placements: readonly Placement[], notice?: string): boolean {
    const groups = new Map(this.groups().map((g) => [g.id, g]));
    const cards = new Map(this.cards().map((c) => [c.id, c]));
    const cardMoves: MoveNoteCards['moves'] = [];
    const cardsBefore: MoveNoteCards['moves'] = [];
    const groupMoves: Placement[] = [];
    const groupsBefore: Placement[] = [];

    for (const { id, x, y } of placements) {
      const group = groups.get(id);
      const card = cards.get(id);
      if (group && (group.x !== x || group.y !== y)) {
        groupMoves.push({ id, x, y });
        groupsBefore.push({ id, x: group.x, y: group.y });
      } else if (card && (card.groupId !== null || card.x !== x || card.y !== y)) {
        cardMoves.push({ id, x, y, groupId: null });
        cardsBefore.push({ id, x: card.x, y: card.y, groupId: card.groupId });
      }
    }
    if (cardMoves.length === 0 && groupMoves.length === 0) return false;

    const apply = (cardList: MoveNoteCards['moves'], groupList: readonly Placement[]) => {
      // The server accepts up to 200 moves per request.
      for (let i = 0; i < cardList.length; i += MOVE_BATCH) {
        this.moveCards({ moves: cardList.slice(i, i + MOVE_BATCH) });
      }
      for (const { id, x, y } of groupList) this.patchGroup(id, { x, y });
    };
    apply(cardMoves, groupMoves);
    this.record(() => apply(cardsBefore, groupsBefore), notice);
    return true;
  }

  /**
   * Deletes several cards at once; they can be recovered with `undo` (recreated), except with
   * `undoable: false` (a new note left blank does not deserve a «Deshacer»).
   */
  removeCards(ids: readonly string[], options: { undoable?: boolean } = {}): void {
    const gone = this.cards().filter((card) => ids.includes(card.id));
    if (gone.length === 0) return;
    this.cards.update((list) => list.filter((card) => !ids.includes(card.id)));
    for (const card of gone) {
      this.api.deleteNoteCard(card.id).subscribe({
        error: (error: unknown) => this.fail(error, 'No se pudo borrar la nota'),
      });
    }
    if (options.undoable === false) return;
    this.record(
      () => gone.forEach((card) => this.restoreCard(card)),
      removedNotice(gone, (card) => this.listOf(card)?.name),
    );
  }

  /** Recreates a deleted card (the server gives it a new id) with its width, state and list. */
  private restoreCard(card: NoteCard, group = card.groupId): void {
    const { text, x, y, itemId } = card;
    const groupId = this.groups().some((g) => g.id === group) ? group : null;
    this.createCard({ text, x, y, groupId, ...(itemId && { itemId }) }).subscribe({
      next: (created) => {
        const patch: UpdateNoteCard = {
          ...(card.w !== NOTE_CARD_WIDTH && { w: card.w }),
          ...(card.doneAt !== null && !created.doneAt && { done: true }),
        };
        if (Object.keys(patch).length > 0) this.patchCard(created.id, patch);
      },
      error: (error: unknown) => this.fail(error, 'No se pudo recuperar la nota'),
    });
  }

  createGroup(input: CreateNoteGroup): Observable<NoteGroup> {
    return this.api
      .createNoteGroup(input)
      .pipe(tap({ next: (group) => this.groups.update((list) => [...list, group]) }));
  }

  patchGroup(id: string, patch: UpdateNoteGroup): void {
    this.groups.update((list) => list.map((g) => (g.id === id ? { ...g, ...patch } : g)));
    this.api.updateNoteGroup(id, patch).subscribe({
      next: (group) => this.groups.update((list) => list.map((g) => (g.id === id ? group : g))),
      error: (error: unknown) => this.fail(error, 'No se pudo guardar el grupo'),
    });
  }

  /** Deletes a group with the notes seen in it; can be undone. */
  removeGroup(group: NoteGroup): void {
    const members = this.cardsIn(group.id);
    const gone = new Set(members.map((card) => card.id));
    this.groups.update((list) => list.filter((g) => g.id !== group.id));
    this.cards.update((list) => list.filter((card) => !gone.has(card.id)));
    this.api.deleteNoteGroup(group.id, true).subscribe({
      next: (released) => released.forEach((card) => this.replaceCard(card)),
      error: (error: unknown) => this.fail(error, 'No se pudo borrar el grupo'),
    });
    this.record(
      () => this.restoreGroup(group, (id) => members.forEach((card) => this.restoreCard(card, id))),
      'Grupo borrado',
    );
  }

  /**
   * Dissolves a group; its cards become loose where they were. Can be undone. Since cards in the group
   * are stacked, `positions` carries each one's real place on the canvas; without it (a phone has no
   * canvas) it is worked out from their stored coordinates.
   */
  dissolveGroup(id: string, positions: ReadonlyMap<string, Point> = new Map()): void {
    const group = this.groups().find((g) => g.id === id);
    if (!group) return;
    const members = this.cards().filter((card) => card.groupId === id);
    this.groups.update((list) => list.filter((g) => g.id !== id));
    // Cards switch to canvas coordinates at once, without waiting for the server, so they do not vanish.
    this.cards.update((list) =>
      list.map((card) =>
        card.groupId === id
          ? { ...card, ...this.releasedAt(card, group, positions), groupId: null }
          : card,
      ),
    );
    this.api.deleteNoteGroup(id).subscribe({
      next: (released) => {
        // The server adds the stored coordinates; if the card was elsewhere, it is corrected.
        const fixes = released.flatMap((card) => {
          const at = this.releasedAt(card, { x: 0, y: 0 }, positions);
          return at.x === card.x && at.y === card.y ? [] : [{ id: card.id, ...at, groupId: null }];
        });
        released.forEach((card) => this.replaceCard(card));
        for (let i = 0; i < fixes.length; i += MOVE_BATCH) {
          this.moveCards({ moves: fixes.slice(i, i + MOVE_BATCH) });
        }
      },
      error: (error: unknown) => this.fail(error, 'No se pudo disolver el grupo'),
    });
    this.record(
      () =>
        this.restoreGroup(group, (groupId) => {
          const moves = members
            .filter((card) => this.cards().some((c) => c.id === card.id))
            .map((card) => ({ id: card.id, x: card.x, y: card.y, groupId }));
          if (moves.length > 0) this.moveCards({ moves });
        }),
      'Grupo disuelto',
    );
  }

  private releasedAt(card: NoteCard, group: Point, positions: ReadonlyMap<string, Point>): Point {
    const { x, y } = positions.get(card.id) ?? toAbsolute(card, group);
    return { x: clampCoord(x), y: clampCoord(y) };
  }

  /** Recreates a group that is gone (its id changes) and fills it. */
  private restoreGroup(group: NoteGroup, fill: (id: string) => void): void {
    const { title, x, y, w, h } = group;
    this.createGroup({ title, x, y, w, h }).subscribe({
      next: (created) => fill(created.id),
      error: (error: unknown) => this.fail(error, 'No se pudo recuperar el grupo'),
    });
  }

  /**
   * Groups cards into an already created group. It records how to undo it: the cards go back to
   * where they were and, once the server confirms, the group (now empty) is deleted.
   */
  adoptCards(group: NoteGroup, moves: MoveNoteCards['moves']): void {
    const ids = new Set(moves.map((m) => m.id));
    const before = this.cards()
      .filter((card) => ids.has(card.id))
      .map((card) => ({ id: card.id, x: card.x, y: card.y, groupId: card.groupId }));
    this.moveCards({ moves });
    this.record(() => {
      this.groups.update((list) => list.filter((g) => g.id !== group.id));
      this.moveCards(
        { moves: before },
        {
          then: () =>
            this.api.deleteNoteGroup(group.id).subscribe({
              error: (error: unknown) => this.fail(error, 'No se pudo deshacer el grupo'),
            }),
        },
      );
    });
  }

  loadDoneOld(): void {
    this.api.doneNoteCards().subscribe({
      next: (cards) => this.doneOld.set(cards),
      error: (error: unknown) =>
        this.error.set(apiErrorMessage(error, 'No se pudieron cargar las terminadas')),
    });
  }

  /** Recovers a finished card: it returns to the canvas, not done. */
  recover(card: NoteCard): void {
    this.doneOld.update((list) => list?.filter((c) => c.id !== card.id) ?? null);
    const restored = { ...card, doneAt: null };
    this.cards.update((list) =>
      list.some((c) => c.id === card.id)
        ? list.map((c) => (c.id === card.id ? restored : c))
        : [...list, restored],
    );
    this.api.updateNoteCard(card.id, { done: false }).subscribe({
      next: (updated) => this.replaceCard(updated),
      error: (error: unknown) => {
        this.fail(error, 'No se pudo recuperar la nota');
        this.loadDoneOld();
      },
    });
  }
}
