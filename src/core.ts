import {
  isProxyObject,
  unstable_batchAsWrite as batchAsWrite,
  unstable_isRef as isRef,
} from 'valtio/vanilla';

import { proxyStates } from './internals.js';
import { enqueue, type Watcher } from './queue.js';
import { collectReads, type Reads } from './tracker.js';

let lastId = 0;

// Calls the listener at the write, before any subscription is delivered.
const addListener = (
  proxyObject: object,
  listener: () => void,
  keys?: (string | symbol)[],
): (() => void) => {
  const proxyState = proxyStates.get(proxyObject)!;
  const { buildingBlocks } = proxyState;
  return buildingBlocks.addListener(buildingBlocks, proxyState, listener, keys);
};

const listenToReads = (reads: Reads, listener: () => void): (() => void)[] => {
  const removeListeners: (() => void)[] = [];
  const wholeProxies = new Set<object>();
  reads.forEach((values, proxyObject) => {
    if (values.size) {
      removeListeners.push(
        addListener(proxyObject, listener, [...values.keys()]),
      );
    }
    values.forEach((value) => {
      // A nested object with no reads or writes under it is used whole.
      if (isProxyObject(value) && !reads.has(value as object)) {
        wholeProxies.add(value as object);
      }
    });
  });
  wholeProxies.forEach((proxyObject) => {
    if (!isRef(proxyObject)) {
      removeListeners.push(addListener(proxyObject, listener));
    }
  });
  return removeListeners;
};

type Unwatch = () => void;

export function watch(fn: () => void, isComputed = false): Unwatch {
  let removeListeners: (() => void)[] = [];
  let stopped = false;
  const unlisten = () => {
    removeListeners.forEach((removeListener) => removeListener());
    removeListeners = [];
  };
  const unwatch = () => {
    stopped = true;
    unlisten();
  };
  const run = () => {
    if (stopped) {
      return;
    }
    // While `fn` runs, so that its own writes don't run it again.
    unlisten();
    const reads: Reads = new Map();
    try {
      collectReads(reads, fn);
    } finally {
      if (!stopped) {
        removeListeners = listenToReads(reads, () => enqueue(watcher));
      }
    }
  };
  const id = ++lastId;
  const watcher: Watcher = { id, isComputed, queued: false, pass: 0, run };
  // What the writes of `fn` trigger runs after the batch, when it listens.
  batchAsWrite(() => {
    try {
      run();
    } catch (error) {
      unwatch();
      throw error;
    }
  });
  if (
    process.env.NODE_ENV !== 'production' &&
    !removeListeners.length &&
    lastId === id
  ) {
    console.warn(
      'An effect or a computed value read no tracked state, so it will not run again. Create the state with proxy(), proxyMap() or proxySet() from valtio-reactive.',
    );
  }
  return unwatch;
}
