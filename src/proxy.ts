import {
  isProxyObject,
  proxy as valtioProxy,
  type Unstable_ProxyOptions as ProxyOptions,
} from 'valtio/vanilla';
import {
  proxyMap as valtioProxyMap,
  proxySet as valtioProxySet,
} from 'valtio/vanilla/utils';

import {
  collectReads,
  discardReads,
  type Reads,
  trackReads,
} from './tracker.js';

const withTracking = (options: ProxyOptions | undefined): ProxyOptions => ({
  // The first enhancer is the outermost, so it sees what the others return.
  unstable_enhancers: [trackReads, ...(options?.unstable_enhancers || [])],
});

const isTracked = (proxyObject: object): boolean => {
  const reads: Reads = new Map();
  collectReads(reads, () => Reflect.has(proxyObject, ''));
  return reads.size > 0;
};

/**
 * Creates a proxy as `proxy` from `valtio` does, with the same arguments, whose
 * reads `effect` and `computed` track. They don't track the proxies that
 * `valtio` creates.
 *
 * An object that already has a proxy from `valtio` keeps it, so it isn't
 * tracked, and that warns in development.
 *
 * @example
 * const state = proxy({ count: 0 });
 * effect(() => console.log(state.count));
 */
export function proxy<T extends object>(target?: T, options?: ProxyOptions): T {
  const proxyObject = valtioProxy(target, withTracking(options));
  if (
    process.env.NODE_ENV !== 'production' &&
    !isTracked(isProxyObject(target) ? target! : proxyObject)
  ) {
    console.warn(
      'The object already has a proxy from valtio, so effect() and computed() can miss its changes. Create it with proxy() from valtio-reactive instead.',
    );
  }
  return proxyObject;
}

// Creating a collection reads its keys, which isn't a read of the effect.
const withoutReads = <T extends object>(collection: T): T => {
  discardReads(collection);
  return collection;
};

/**
 * Creates a `proxyMap` as `valtio/utils` does, with the same arguments, whose
 * reads `effect` and `computed` track.
 *
 * @example
 * const map = proxyMap([['key', 'value']]);
 * effect(() => console.log(map.get('key')));
 */
export function proxyMap<K, V>(
  entries?: Iterable<[K, V]> | null,
  options?: ProxyOptions,
): ReturnType<typeof valtioProxyMap<K, V>> {
  return withoutReads(valtioProxyMap(entries, withTracking(options)));
}

/**
 * Creates a `proxySet` as `valtio/utils` does, with the same arguments, whose
 * reads `effect` and `computed` track. The sets that its methods return, such as
 * `union`, aren't tracked, so pass them to `proxySet` to track them.
 *
 * @example
 * const set = proxySet(['a']);
 * effect(() => console.log(set.has('a')));
 */
export function proxySet<T>(
  values?: Iterable<T> | null,
  options?: ProxyOptions,
): ReturnType<typeof valtioProxySet<T>> {
  return withoutReads(valtioProxySet(values, withTracking(options)));
}
