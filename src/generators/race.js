// @ts-self-types="./race.d.ts"

// Pure generator factory for `race`. Runtime-neutral — drives any
// async-iterator pullers. Both `src/race.js` (Node) and `src/web/race.js`
// (Web) consume this; the per-runtime puller adapter and output-stream wrap
// are supplied by the wrapper. Internal — the public surface lives on the
// wrapper files.

const raceGen = (pullers, _options) => {
  const n = pullers.length;

  return async function* generator() {
    // Re-racing an idle promise retains a new reaction for every other
    // source's value. Subscribe once per pull; at most one result per source
    // can wait here because a source is only restarted after its value yields.
    const ready = [];
    let liveCount = n;
    let active = true;
    let resume;
    const settle = result => {
      if (!active) return;
      ready.push(result);
      if (resume) {
        resume();
        resume = undefined;
      }
    };
    const pull = index =>
      pullers[index].next().then(
        result => settle({index, result}),
        error => settle({failed: true, error})
      );

    try {
      for (let i = 0; i < n; ++i) pull(i);
      while (liveCount > 0) {
        if (!ready.length) await new Promise(resolve => (resume = resolve));
        const r = ready.shift();
        if (r.failed) throw r.error;
        if (r.result.done) {
          --liveCount;
        } else {
          yield r.result.value;
          pull(r.index);
        }
      }
    } finally {
      active = false;
      ready.length = 0;
      for (let i = 0; i < n; ++i) {
        if (typeof pullers[i]?.return == 'function') pullers[i].return();
      }
    }
  };
};

export default raceGen;
export {raceGen};
