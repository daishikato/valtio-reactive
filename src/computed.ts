import { watch } from './core.js';
import { proxy } from './proxy.js';

/**
 * Creates a proxy whose properties have the results of the functions in `obj`,
 * and are updated after each change of the state that they read.
 *
 * It never stops updating, so use it for state that lives as long as the app.
 *
 * @example
 * const derived = computed({ double: () => state.count * 2 });
 */
export function computed<T extends object>(obj: {
  [K in keyof T]: () => T[K];
}): T {
  const computedState = proxy({}) as T;
  for (const key in obj) {
    watch(() => {
      computedState[key] = obj[key]();
    }, true);
  }
  return computedState;
}
