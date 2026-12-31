import test from 'tape-six';

import raceGen from '../../src/generators/race.js';

test.asPromise('race: subscriptions stay bounded while one input is idle', async (t, resolve) => {
  let subscriptions = 0,
    release,
    next = 0;
  class TrackedPromise extends Promise {
    then(...args) {
      ++subscriptions;
      return super.then(...args);
    }
  }
  const idle = new TrackedPromise(r => (release = r));
  const iterator = raceGen([
    {next: async () => (next < 128 ? {value: next++} : {done: true})},
    {next: () => idle}
  ])();
  try {
    const output = [];
    for (let i = 0; i < 128; ++i) output.push((await iterator.next()).value);
    t.deepEqual(
      output,
      Array.from({length: 128}, (_, i) => i)
    );
    t.ok(subscriptions <= 2, `idle input has ${subscriptions} subscriptions`);
    release({done: true});
    t.ok((await iterator.next()).done);
  } finally {
    release({done: true});
    await iterator.return();
  }
  resolve();
});

test.asPromise(
  'race: retains ready values without reading ahead on paused sources',
  async (t, resolve) => {
    const release = [],
      calls = [0, 0, 0];
    const pullers = calls.map((_, index) => ({
      next() {
        if (++calls[index] > 1) return Promise.resolve({done: true});
        return new Promise(r => (release[index] = r));
      }
    }));
    const iterator = raceGen(pullers)();
    const first = iterator.next();
    release[0]({value: 'a'});
    t.equal((await first).value, 'a');
    release[1]({value: 'b'});
    release[2]({value: 'c'});
    await Promise.resolve();
    t.deepEqual(calls, [1, 1, 1]);
    const rest = [];
    for await (const value of iterator) rest.push(value);
    t.deepEqual(rest, ['b', 'c']);
    t.deepEqual(calls, [2, 2, 2]);
    resolve();
  }
);

test.asPromise('race: preserves rejection values and releases every input', async (t, resolve) => {
  for (const reason of [undefined, null, 0, new Error('input failed')]) {
    const returned = [];
    const iterator = raceGen([
      {next: () => Promise.reject(reason), return: () => returned.push(0)},
      {next: () => Promise.resolve({done: true}), return: () => returned.push(1)}
    ])();
    try {
      await iterator.next();
      t.fail('expected input rejection');
    } catch (error) {
      t.equal(error, reason);
    }
    t.deepEqual(returned, [0, 1]);
  }
  resolve();
});

test.asPromise(
  'race: releases inputs on early return and handles late rejection',
  async (t, resolve) => {
    let rejectIdle;
    const idle = new Promise((_, reject) => (rejectIdle = reject));
    const returned = [];
    const iterator = raceGen([
      {next: async () => ({value: 'ready'}), return: () => returned.push(0)},
      {next: () => idle, return: () => returned.push(1)}
    ])();
    t.equal((await iterator.next()).value, 'ready');
    await iterator.return();
    rejectIdle(new Error('late failure'));
    await Promise.resolve();
    t.deepEqual(returned, [0, 1]);
    t.ok((await iterator.next()).done);
    resolve();
  }
);
