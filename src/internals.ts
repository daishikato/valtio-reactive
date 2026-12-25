import {
  proxy,
  type Unstable_GlobalState as GlobalState,
} from 'valtio/vanilla';

const globalStates: GlobalState[] = [];

// Only an enhancer gets the global state.
proxy(
  {},
  {
    unstable_enhancers: [
      (blocks, globalState) => {
        globalStates.push(globalState);
        return blocks;
      },
    ],
  },
);

export const {
  batch: batchState,
  ownKeysKey,
  proxyStates,
  targetStates,
} = globalStates[0]!;
