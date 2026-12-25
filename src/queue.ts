import { batchState } from './internals.js';

export type Watcher = {
  id: number;
  isComputed: boolean;
  queued: boolean;
  pass: number;
  run: () => void;
};

// Sorted from `head` on, but only while flushing.
type Queue = { watchers: Watcher[]; head: number };

const computedQueue: Queue = { watchers: [], head: 0 };
const effectQueue: Queue = { watchers: [], head: 0 };
let flushing = false;

// A pass runs the effects by id. One that is queued after its turn waits for the
// next pass, so that it runs once for all the effects before it.
let currentPass = 0;
let lastEffectId = 0;

export let lastId = 0;
let watcherCount = 0;

export const createWatcher = (
  run: () => void,
  isComputed: boolean,
): Watcher => {
  ++watcherCount;
  return { id: ++lastId, isComputed, queued: false, pass: 0, run };
};

export const forgetWatcher = () => {
  --watcherCount;
};

// By id, since a watcher can use what those created before it make.
const compare = (a: Watcher, b: Watcher): number =>
  a.pass - b.pass || a.id - b.id;

const insert = ({ watchers, head }: Queue, watcher: Watcher) => {
  let low = head;
  let high = watchers.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (compare(watchers[middle]!, watcher) > 0) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }
  watchers.splice(low, 0, watcher);
};

const takeNext = (queue: Queue): Watcher | undefined => {
  const watcher = queue.watchers[queue.head++];
  if (watcher) {
    watcher.queued = false;
  } else {
    queue.watchers.length = queue.head = 0;
  }
  return watcher;
};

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
  computedQueue.watchers.sort(compare);
  effectQueue.watchers.sort(compare);
  // Far more than a long chain or many effects take, so it is likely a loop.
  const maxRuns = 10_000 + watcherCount * 10;
  let runs = 0;
  let watcher: Watcher | undefined;
  // Computed values go first, so that no effect sees an old one.
  while ((watcher = takeNext(computedQueue) || takeNext(effectQueue))) {
    if (++runs > maxRuns) {
      continue;
    }
    if (!watcher.isComputed) {
      currentPass = watcher.pass;
      lastEffectId = watcher.id;
    }
    try {
      watcher.run();
    } catch (error) {
      throwInDelivery(error);
    }
  }
  if (runs > maxRuns) {
    throwInDelivery(
      new Error(
        'Effects or computed values keep running each other. Check for ones that change what each other reads.',
      ),
    );
  }
  currentPass = lastEffectId = 0;
  flushing = false;
};

const flushSubscription = { active: true, callback: flush };

export const enqueue = (watcher: Watcher) => {
  if (watcher.queued) {
    return;
  }
  watcher.queued = true;
  const queue = watcher.isComputed ? computedQueue : effectQueue;
  if (flushing) {
    const hasTurn = watcher.isComputed || watcher.id > lastEffectId;
    watcher.pass = hasTurn ? currentPass : currentPass + 1;
    insert(queue, watcher);
    return;
  }
  watcher.pass = 0;
  queue.watchers.push(watcher);
  if (!batchState.pending.has(flushSubscription)) {
    // Ahead of the other subscriptions, so that they see the new computed values.
    batchState.pending = new Set([flushSubscription, ...batchState.pending]);
  }
};
