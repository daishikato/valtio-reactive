import { batchState } from './internals.js';

export type Watcher = {
  id: number;
  isComputed: boolean;
  queued: boolean;
  pass: number;
  run: () => void;
};

const MAX_PASSES = 100;

// Sorted from `head` on, but only while flushing.
const queue: Watcher[] = [];
let head = 0;
let flushing = false;

// A pass runs the effects by id. One that is queued after its turn waits for the
// next pass, so only a loop, or a long chain in reverse, takes many.
let currentPass = 0;
let lastEffectId = 0;

// By id, since a watcher can use what those created before it make. Computed
// values go first, so that no effect sees an old one.
const compare = (a: Watcher, b: Watcher): number =>
  a.pass - b.pass || Number(b.isComputed) - Number(a.isComputed) || a.id - b.id;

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
  queue.sort(compare);
  while (head < queue.length) {
    const watcher = queue[head++]!;
    watcher.queued = false;
    if (watcher.pass > currentPass) {
      currentPass = watcher.pass;
      lastEffectId = 0;
    }
    if (currentPass < MAX_PASSES) {
      if (!watcher.isComputed) {
        lastEffectId = watcher.id;
      }
      try {
        watcher.run();
      } catch (error) {
        throwInDelivery(error);
      }
    }
  }
  if (currentPass === MAX_PASSES) {
    throwInDelivery(
      new Error(
        'Effects keep running each other. Check for effects that write what each other reads.',
      ),
    );
  }
  queue.length = head = currentPass = lastEffectId = 0;
  flushing = false;
};

const flushSubscription = { active: true, callback: flush };

export const scheduleFlush = () => {
  batchState.pending.add(flushSubscription);
};

export const enqueue = (watcher: Watcher) => {
  if (!watcher.queued) {
    watcher.queued = true;
    watcher.pass =
      watcher.isComputed || watcher.id > lastEffectId
        ? currentPass
        : currentPass + 1;
    let index = queue.length;
    while (
      flushing &&
      index > head &&
      compare(queue[index - 1]!, watcher) > 0
    ) {
      index--;
    }
    queue.splice(index, 0, watcher);
    scheduleFlush();
  }
};
