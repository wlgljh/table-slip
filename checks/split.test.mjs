import test from 'node:test';
import assert from 'node:assert/strict';
import { split, parseAmount, yuan, label, namesOf, draftOf } from '../split.mjs';

const item = (cents, who, paidBy = 0, title = '餐费') => ({ cents, who, paidBy, title });
const people = (n) => Array.from({ length: n }, (_, i) => '朋友' + (i + 1));
const book = (n, items) => ({ names: people(n), items });

test('whole-fen input accepts ordinary and full-width keypads, without rounding a third decimal', () => {
  for (const [input, cents] of [
    ['0.01', 1],
    ['９９．９', 9990],
    [' 10000 ', 1000000],
    ['0001.2', 120],
    ['999999.99', 99999999],
  ]) {
    assert.equal(parseAmount(input), cents);
    assert.equal(parseAmount(yuan(cents)), cents);
  }
  for (const s of [
    '.5',
    '1.',
    '0',
    '1e2',
    '0.001',
    '-1',
    '4,50',
    '1,000.11',
    '20元',
    '²',
    '￥20',
    '1 0',
    '1000000',
  ])
    assert.throws(() => parseAmount(s));
  assert.equal(yuan(5999999940), '59999999.40');
  assert.throws(() => yuan(0.1));
});

test('three 10 yuan rounds split three ways give every person exactly 10 yuan', () => {
  const r = split(
    book(
      3,
      Array.from({ length: 3 }, (_, i) => item(1000, [0, 1, 2], i)),
    ),
  );
  assert.deepEqual(
    r.people.map((p) => p.share),
    [1000, 1000, 1000],
  );
  assert.equal(r.transfers.length, 0);
  for (const row of r.lines) assert.deepEqual([...row.shares].sort(), [333, 333, 334]);
  assert.match(draftOf(r), /无需补差/);
});

test('separate subsets cannot each be charged the same leftover cent', () => {
  const r = split(book(4, [item(1, [0, 1]), item(1, [2, 3])]));
  assert.deepEqual(
    r.people.map((p) => p.share),
    [1, 0, 1, 0],
  );
  assert.deepEqual(r.lines[0].shares, [1, 0, null, null]);
  assert.deepEqual(r.lines[1].shares, [null, null, 1, 0]);
});

test('a payer may sit out and one person may cover only their own item', () => {
  const r = split(book(3, [item(999, [1, 2], 0), item(100, [0], 0)]));
  assert.deepEqual(
    r.people.map((x) => x.share),
    [100, 500, 499],
  );
  assert.deepEqual(r.transfers, [
    { from: 1, to: 0, cents: 500 },
    { from: 2, to: 0, cents: 499 },
  ]);
  assert.doesNotMatch(draftOf(r, false), /餐费|分摊|已垫/);
  assert.match(draftOf(r), /朋友1 垫/);
});

test('check the displayed example down to each transfer', () => {
  const input = {
    names: ['小满', '阿川', '小鹿'],
    items: [
      item(12800, [0, 1, 2]),
      item(1990, [1, 2], 1, '饮料'),
      item(2600, [0, 1, 2], 2, '打车'),
    ],
  };
  const copy = structuredClone(input);
  const r = split(input);
  assert.deepEqual(copy, input);
  assert.equal(r.total, 17390);
  assert.deepEqual(
    r.people.map((p) => p.share),
    [5134, 6128, 6128],
  );
  assert.equal(r.lines[1].shares[0], null);
  assert.match(draftOf(r), /阿川 → 小满  41\.38 元/);
  assert.match(draftOf(r), /小鹿 → 小满  35\.28 元/);
  assert.deepEqual(split(input), r);
});

test('empty books cannot produce a payment draft. Ambiguous names, rows and amounts are rejected', () => {
  const empty = split(book(2, []));
  assert.equal(empty.total, 0);
  assert.throws(() => draftOf(empty));
  assert.equal(label(' 张 さん  ', true), '张 さん');
  for (const names of [
    ['Ａ', 'a'],
    ['é', 'e\u0301'],
    ['A', ' '],
    ['A', 'x\nb'],
    ['A', 'x，B'],
    ['A', 'x\u202e'],
    ['A'],
    people(13),
  ])
    assert.throws(() => namesOf(names));
  for (const x of [
    item(1, []),
    item(1, [1, 1]),
    item(1, [0, 2]),
    item(-3, [0]),
    item(0.2, [1]),
    item(100000000, [1]),
    item(1, [1], -1),
    item(1, [1], '0'),
    item(1, [1], 0, ''),
  ])
    assert.throws(() => split(book(2, [x])));
  assert.throws(() => split(book(2, Array(61).fill(item(1, [0])))));
});

function verify(b, r) {
  const n = b.names.length;
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  assert.equal(r.total, sum(b.items.map((it) => it.cents)));
  const per = Array(n).fill(0),
    targets = Array(n).fill(0),
    paid = Array(n).fill(0);
  for (const [i, it] of b.items.entries()) {
    paid[it.paidBy] += it.cents;
    const shares = r.lines[i].shares;
    assert.equal(sum(shares), it.cents);
    for (let j = 0; j < n; j++) {
      if (!it.who.includes(j)) {
        assert.equal(shares[j], null);
        continue;
      }
      assert.ok(Number.isInteger(shares[j]));
      assert.ok(Math.abs(shares[j] * it.who.length - it.cents) < it.who.length);
      per[j] += shares[j];
      targets[j] += it.cents * (27720 / it.who.length);
    }
  }
  const net = paid.map((p, i) => p - per[i]);
  assert.ok(r.transfers.length < n);
  for (const x of r.transfers) {
    assert.ok(Number.isSafeInteger(x.cents) && x.cents > 0 && net[x.from] < 0 && net[x.to] > 0);
    net[x.to] -= x.cents;
    net[x.from] += x.cents;
  }
  for (let i = 0; i < n; i++) {
    assert.equal(net[i], 0);
    assert.equal(r.people[i].paid, paid[i]);
    assert.equal(r.people[i].share, per[i]);
    assert.ok(Math.abs(per[i] * 27720 - targets[i]) < 27720);
  }
}

// Enumerate every allocation instead of using the allocator. Work in twelfths of
// a cent so that every subset of a four-person table has an exact denominator.
test('all triples of non-trivial four-person residuals minimize total absolute rounding error', (t) => {
  const rows = [];
  for (let mask = 1; mask < 16; mask++) {
    const who = [0, 1, 2, 3].filter((p) => mask & (1 << p));
    for (let cents = 1; cents < who.length; cents++) {
      const choices = [];
      for (let take = 1; take < 16; take++)
        if ((take & mask) === take && who.filter((p) => take & (1 << p)).length === cents) {
          choices.push([0, 1, 2, 3].map((i) => Number(Boolean(take & (1 << i)))));
        }
      rows.push({
        bill: item(cents, who),
        choices,
        target: [0, 1, 2, 3].map((i) => (who.includes(i) ? (12 * cents) / who.length : 0)),
      });
    }
  }
  let cases = 0,
    checked = 0;
  for (const a of rows)
    for (const b of rows)
      for (const c of rows) {
        const table = book(4, [a.bill, b.bill, c.bill]);
        const r = split(table);
        verify(table, r);
        const target = a.target.map((v, i) => v + b.target[i] + c.target[i]);
        let best = Infinity;
        for (const x of a.choices)
          for (const y of b.choices)
            for (const z of c.choices) {
              let err = 0;
              for (let i = 0; i < 4; i++)
                err += Math.abs(12 * (x[i] + y[i] + z[i]) - target[i]);
              if (err < best) best = err;
              checked++;
            }
        assert.equal(
          r.people.reduce((s, p, i) => s + Math.abs(12 * p.share - target[i]), 0),
          best,
        );
        cases++;
      }
  t.diagnostic(JSON.stringify({ cases, checked }));
  assert.equal(cases, 4913);
});

test('mixed groups, multiple payers, maximum amounts and 12-person full tables', (t) => {
  let state = 540513;
  const next = (n) => {
    state = (1664525 * state + 1013904223) >>> 0;
    return Math.floor((state / 4294967296) * n);
  };
  let nItems = 0,
    nMoves = 0;
  for (let i = 0; i < 1500; i++) {
    const n = 2 + next(11);
    const b = book(
      n,
      Array.from({ length: 1 + next(60) }, () => {
        const who = Array.from({ length: n }, (_, p) => p).filter(() => next(3) !== 0);
        if (!who.length) who.push(next(n));
        return item(next(99999999) + 1, who, next(n));
      }),
    );
    const r = split(b);
    verify(b, r);
    nItems += b.items.length;
    nMoves += r.transfers.length;
  }
  const full = book(
    12,
    Array.from({ length: 60 }, (_, i) =>
      item(
        99999999,
        Array.from({ length: 12 }, (_, p) => p),
        i % 12,
      ),
    ),
  );
  const result = split(full);
  verify(full, result);
  assert.equal(result.total, 5999999940);
  assert.equal(result.transfers.length, 0);
  t.diagnostic(JSON.stringify({ tables: 1500, nItems, nMoves }));
});
