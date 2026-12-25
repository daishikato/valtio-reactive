import { batchState } from './internals.js';

export type Watcher = {
  id: number;
  isComputed: boolean;
  queued: boolean;
  pass: number;
  run: () => void;
};

// The latest pass and id that ran, and the latest pass in which one ran first.
type Turn = { pass: number; id: number; newPass: number };

const MAX_PASSES = 100;

const createTurn = (): Turn => ({ pass: 0, id: 0, newPass: 0 });

// Sorted from `head` on, but only while flushing.
const queue: Watcher[] = [];
let head = 0;
let flushing = false;
let effectTurn = createTurn();
let computedTurn = createTurn();
const ran = new Set<Watcher>();

export let lastId = 0;
let lastIdBeforeFlush = Infinity;

export const createWatcher = (
  run: () => void,
  isComputed: boolean,
): Watcher => ({ id: ++lastId, isComputed, queued: false, pass: 0, run });

// Computed values go first, so that no effect sees an old one. Then by id, since
// a watcher can use what those created before it make.
const compare = (a: Watcher, b: Watcher): number =>
  Number(b.isComputed) - Number(a.isComputed) || a.pass - b.pass || a.id - b.id;

// In a subscription of its own, so that valtio reports each error by itself.
const throwInDelivery = (error: unknown) => {
  batchState.pending.add({
    active: true,
    callback: () => {
      throw error;
    },
  });
};

const flush = () => {
  flushing = true;
  lastIdBeforeFlush = lastId;
  queue.sort(compare);
  let isLoop = false;
  while (head < queue.length) {
    const watcher = queue[head++]!;
    watcher.queued = false;
    if (isLoop) {
      continue;
    }
    const turn = watcher.isComputed ? computedTurn : effectTurn;
    turn.pass = watcher.pass;
    turn.id = watcher.id;
    if (!ran.has(watcher) && watcher.id <= lastIdBeforeFlush) {
      ran.add(watcher);
      turn.newPass = turn.pass;
    }
    // A long chain takes many passes too, but each runs an effect for the first time.
    if (turn.pass - turn.newPass >= MAX_PASSES) {
      isLoop = true;
      throwInDelivery(
        new Error(
          'Effects or computed values keep running each other. Check for ones that change what each other reads.',
        ),
      );
      continue;
    }
    if (!watcher.isComputed) {
      computedTurn = createTurn();
    }
    try {
      watcher.run();
    } catch (error) {
      throwInDelivery(error);
    }
  }
  queue.length = head = 0;
  effectTurn = createTurn();
  computedTurn = createTurn();
  ran.clear();
  lastIdBeforeFlush = Infinity;
  flushing = false;
};

const flushSubscription = { active: true, callback: flush };

// Ahead of the other subscriptions, so that they see the new computed values.
export const scheduleFlush = () => {
  if (!batchState.pending.has(flushSubscription)) {
    batchState.pending = new Set([flushSubscription, ...batchState.pending]);
  }
};

const findIndex = (watcher: Watcher): number => {
  let low = head;
  let high = queue.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (compare(queue[middle]!, watcher) > 0) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }
  return low;
};

export const enqueue = (watcher: Watcher) => {
  if (watcher.queued) {
    return;
  }
  watcher.queued = true;
  const turn = watcher.isComputed ? computedTurn : effectTurn;
  // One created in this flush waits too, so that a loop of new ones takes passes.
  const hasTurn = watcher.id > turn.id && watcher.id <= lastIdBeforeFlush;
  watcher.pass = hasTurn ? turn.pass : turn.pass + 1;
  queue.splice(flushing ? findIndex(watcher) : queue.length, 0, watcher);
  scheduleFlush();
};
