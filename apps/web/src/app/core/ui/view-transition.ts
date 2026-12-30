import { prefersReducedMotion } from './viewport';

/** The one on screen: another change in the middle takes its place. */
let current: ViewTransition | undefined;

/** Whether a change will be seen moving: a browser that can, for someone who has not asked for calm. */
export function canTransition(): boolean {
  return !!document.startViewTransition && !prefersReducedMotion();
}

/**
 * Makes a change of the page with the browser going from a picture of it before to one after
 * (`::view-transition` in styles/_motion.scss), so nothing in it has to animate itself. `change` leaves
 * the DOM as it ends up: with signals, it ends in `ApplicationRef.tick()`. When it takes a moment (another
 * page of the router), it says when it is done with a promise.
 *
 * With `moves`, the change is only of a part of the screen: `<html>` carries it as `data-moves` while it
 * lasts, and the styles say which part and how. Without it the whole page fades. In a browser without
 * view transitions, or for someone who asks for less motion, it changes at once.
 */
export function viewTransition(change: () => void | Promise<unknown>, moves = ''): void {
  if (!canTransition()) {
    void change();
    return;
  }
  const { dataset } = document.documentElement;
  if (moves) dataset['moves'] = moves;
  else delete dataset['moves'];
  const transition = document.startViewTransition(change);
  current = transition;
  const done = () => {
    if (current !== transition) return;
    current = undefined;
    delete dataset['moves'];
  };
  // Another change in the middle, or a hidden tab, skips it: the page changes all the same.
  transition.ready.catch(() => undefined);
  transition.finished.then(done, done);
}
