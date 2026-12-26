// The largest supported table is 12 people and 60 items. All amounts are
// integer fen. 27,720 is divisible by every possible group size from 1 to 12.
const UNIT = 27720;
export const MAX_PEOPLE = 12;
export const MAX_ITEMS = 60;
const MAX_ITEM_FEN = 99999999;

function check(condition, message) {
  if (!condition) throw new Error(message);
}
export function parseAmount(raw) {
  const value = String(raw)
    .trim()
    .replace(/[０-９．]/g, (s) => String.fromCharCode(s.charCodeAt(0) - 0xfee0));
  check(
    /^[0-9]{1,6}(?:\.[0-9]{1,2})?$/.test(value),
    '请输入 0.01 到 999999.99 元，最多两位小数。',
  );
  const [whole, fraction = ''] = value.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  check(cents > 0, '金额至少要有 0.01 元。');
  return cents;
}

export function yuan(cents) {
  check(Number.isSafeInteger(cents) && cents >= 0, '金额有误。');
  return Math.floor(cents / 100) + '.' + String(cents % 100).padStart(2, '0');
}

export function label(raw, isPerson = false) {
  check(typeof raw === 'string', '名称应为文字。');
  const s = raw.trim().normalize('NFC');
  const max = isPerson ? 12 : 24;
  check(
    s && [...s].length <= max,
    (isPerson ? '昵称' : '项目名') + '请填 1 到 ' + max + ' 个字。',
  );
  check(
    !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(s) && !(isPerson && /[，,、；;→｜|]/u.test(s)),
    '请删掉换行、分隔符或不可见字符。',
  );
  return s;
}

export function namesOf(names) {
  check(
    Array.isArray(names) && names.length >= 2 && names.length <= MAX_PEOPLE,
    '请填写 2 到 12 位成员。',
  );
  const clean = Array.from(names, (s) => label(s, true));
  check(
    new Set(clean.map((s) => s.normalize('NFKC').toLowerCase())).size === clean.length,
    '昵称重复了，给同名的朋友加个称呼吧。',
  );
  return clean;
}

export function split(table) {
  const names = namesOf(table.names);
  const items = table.items;
  check(Array.isArray(items) && items.length <= MAX_ITEMS, '一桌最多记 60 笔。');
  const n = names.length;
  const person = (id) => Number.isInteger(id) && id >= 0 && id < n;
  const people = names.map((name, id) => ({ id, name, paid: 0, share: 0, balance: 0 }));
  const fractions = Array(n).fill(0);
  let total = 0;
  const lines = Array.from(items, (it) => {
    check(person(it?.paidBy), '请选择垫付人。');
    const { paidBy, cents } = it;
    const title = label(it.title);
    check(Number.isSafeInteger(cents) && cents >= 1 && cents <= MAX_ITEM_FEN, '金额超出范围。');
    check(Array.isArray(it.who) && it.who.length && it.who.length <= n, '每笔至少选一人分摊。');
    const who = Array.from(it.who);
    check(who.every(person) && new Set(who).size === who.length, '分摊人有重复或不在桌上。');
    who.sort((a, b) => a - b);
    const base = Math.floor(cents / who.length),
      left = cents % who.length;
    const shares = Array(n).fill(null);
    for (const p of who) {
      shares[p] = base;
      fractions[p] += left * (UNIT / who.length);
    }
    total += cents;
    people[paidBy].paid += cents;
    return { title, cents, paidBy, who, shares, left, extra: new Set() };
  });

  // One edge per participant per item. An alternating path relocates
  // previously assigned cents without changing another person's total.
  function award(personId) {
    const seenPeople = new Set(),
      seenLines = new Set();
    function find(id) {
      if (seenPeople.has(id)) return false;
      seenPeople.add(id);
      for (const line of lines) {
        if (
          line.left === 0 ||
          seenLines.has(line) ||
          line.shares[id] === null ||
          line.extra.has(id)
        )
          continue;
        seenLines.add(line);
        if (line.extra.size < line.left) {
          line.extra.add(id);
          return true;
        }
        for (const prev of line.extra)
          if (find(prev)) {
            line.extra.delete(prev);
            line.extra.add(id);
            return true;
          }
      }
      return false;
    }
    return find(personId);
  }
  // First fulfill every whole cent in the column totals. Then try
  // optional cents by descending fraction, breaking ties by seat order.
  for (const { id } of people) {
    for (let i = 0; i < Math.floor(fractions[id] / UNIT); i++)
      check(award(id), '分摊校验失败。');
  }
  const remainder = (id) => fractions[id] % UNIT;
  const order = people
    .map((p) => p.id)
    .filter((id) => remainder(id) > 0)
    .sort((a, b) => remainder(b) - remainder(a) || a - b);
  for (const id of order) award(id);

  let adjusted = 0;
  const result = lines.map(({ title, cents, paidBy, who, shares, left, extra }) => {
    check(extra.size === left, '有未分配的尾数。');
    if (left) adjusted++;
    for (const id of who) {
      if (extra.has(id)) shares[id]++;
      people[id].share += shares[id];
    }
    check(who.reduce((a, id) => a + shares[id], 0) === cents, '单笔合计不符。');
    return { title, cents, paidBy, who, shares };
  });
  const receive = [],
    give = [];
  for (const p of people) {
    p.balance = p.paid - p.share;
    if (p.balance > 0) receive.push({ id: p.id, amount: p.balance });
    if (p.balance < 0) give.push({ id: p.id, amount: -p.balance });
  }
  const largest = (a, b) => b.amount - a.amount || a.id - b.id;
  const transfers = [];
  while (give.length && receive.length) {
    const from = give.sort(largest)[0],
      to = receive.sort(largest)[0];
    const cents = Math.min(from.amount, to.amount);
    transfers.push({ from: from.id, to: to.id, cents });
    if ((from.amount -= cents) === 0) give.shift();
    if ((to.amount -= cents) === 0) receive.shift();
  }
  check(
    !give.length && !receive.length && people.reduce((a, p) => a + p.share, 0) === total,
    '总额校验失败。',
  );
  return { total, lines: result, people, transfers, adjusted };
}

export function draftOf(result, detail = true) {
  const { people, lines, transfers, total, adjusted } = result;
  check(lines.length, '请先记一笔。');
  const name = (id) => people[id].name;
  const out = [
    '一桌账 · ' + people.length + ' 人 ' + lines.length + ' 笔，共 ' + yuan(total) + ' 元',
  ];
  if (transfers.length) out.push('补差建议（付款人 → 收款人）');
  for (const move of transfers)
    out.push(name(move.from) + ' → ' + name(move.to) + '  ' + yuan(move.cents) + ' 元');
  if (!transfers.length) out.push('每个人的垫付和分摊相抵，无需补差。');
  if (detail) {
    out.push('', '每人分摊 / 已垫（元）');
    for (const p of people) out.push(p.name + '  ' + yuan(p.share) + ' / ' + yuan(p.paid));
    out.push('', '逐笔核对（元）');
    for (const r of lines) {
      out.push(r.title + '  ' + yuan(r.cents) + ' · ' + name(r.paidBy) + ' 垫');
      out.push('  ' + r.who.map((i) => name(i) + ' ' + yuan(r.shares[i])).join('，'));
    }
    if (adjusted) out.push('余下的几分按整桌分配，每笔都能对回原价。');
  }
  out.push('', '只供核对，未发起转账。');
  return out.join('\n');
}
