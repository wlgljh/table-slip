import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import axe from 'axe-core';
import * as csstree from 'css-tree';

const html = readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
function app(t, clipboard) {
  const errors = [];
  const dom = new JSDOM(html, {
    url: 'https://local.invalid/table-slip/',
    runScripts: 'dangerously',
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
    beforeParse(w) {
      w.HTMLDialogElement.prototype.showModal = function () {
        assert.ok(!this.open);
        this.open = true;
      };
      w.HTMLDialogElement.prototype.close = function () {
        this.open = false;
      };
      if (clipboard) Object.defineProperty(w.navigator, 'clipboard', { value: clipboard });
    },
  });
  const w = dom.window,
    d = w.document;
  const el = (id) => d.getElementById(id);
  const all = (selector) => [...d.querySelectorAll(selector)];
  const tx = (id) => el(id).textContent.replace(/\s+/g, ' ').trim();
  const click = (id) => {
    const btn = el(id);
    assert.ok(btn, 'missing ' + id);
    btn.focus();
    btn.click();
  };
  const set = (id, value) => {
    el(id).value = value;
    el(id).dispatchEvent(new w.Event('input', { bubbles: true }));
  };
  const fresh = (value = '小标、奶糖、阿卓') => {
    click('new-table');
    set('names', value);
    click('save');
  };
  const expense = (title, cost, payer = 0) => {
    click('new-item');
    set('title', title);
    set('cost', cost);
    set('payer', payer);
    click('save');
  };
  t.after(() => {
    const stored = [w.localStorage.length, w.sessionStorage.length, d.cookie];
    w.close();
    assert.deepEqual(errors, []);
    assert.deepEqual(stored, [0, 0, '']);
  });
  return { d, w, el, tx, all, click, set, fresh, expense };
}

test('one HTML, a matching script digest, parsable CSS and no network or tracking APIs', (t) => {
  const { d, all } = app(t);
  assert.equal(all('script').length, 1);
  assert.equal(all('script[src],link[rel=stylesheet],img,iframe,form[action]').length, 0);
  const script = d.querySelector('script').textContent;
  const hash = createHash('sha256').update(script).digest('base64');
  const csp = d.querySelector('meta[http-equiv]').content;
  assert.ok(csp.includes("script-src 'sha256-" + hash + "'"));
  assert.ok(csp.includes("connect-src 'none'"));
  assert.doesNotMatch(
    script,
    /\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon|cookie|localStorage|sessionStorage|indexedDB|eval|readText)\b/,
  );
  const css = d.querySelector('style').textContent;
  csstree.parse(css, {
    onParseError: (e) => {
      throw e;
    },
  });
  assert.doesNotMatch(css, /@import|url\s*\(/i);
  assert.equal(all('[id]').length, new Set(all('[id]').map((x) => x.id)).size);
});

test('dinner omits the non-drinker, handles a split edit and restores the exact original', (t) => {
  const { click, tx, el, all } = app(t);
  assert.equal(all('.amount')[0].textContent, '¥173.90');
  assert.equal(all('.transfer').length, 2);
  click('share-0');
  assert.equal(el('lines-0').hidden, false);
  assert.doesNotMatch(tx('lines-0'), /饮料/);
  click('share-1');
  assert.equal(el('lines-0').hidden, true);
  assert.match(tx('lines-1'), /饮料.*摊 ¥9\.95/);
  click('share-1');
  assert.equal(el('share-1').getAttribute('aria-expanded'), 'false');
  const original = tx('slip');
  click('item-1');
  assert.equal(all('[name=share]:checked').length, 2);
  click('select-all');
  assert.match(tx('selected'), /3 \/ 3 人分摊.*6.63–6.64/);
  click('save');
  assert.doesNotMatch(tx('slip'), /41\.38/);
  click('undo');
  assert.equal(tx('slip'), original);
  assert.ok(el('undo').disabled);
});

test('the zero-transfer example has no fake zero amount transfers', (t) => {
  const { click, all, tx, el } = app(t);
  click('example');
  assert.equal(all('.transfer').length, 0);
  assert.match(tx('slip'), /无需补差/);
  for (const row of all('.person'))
    assert.deepEqual(
      [...row.querySelectorAll('td')].map((td) => td.textContent),
      ['10.00', '10.00'],
    );
  click('preview');
  assert.match(el('draft').value, /示例账单.*\n.*\n每个人/);
  click('cancel');
  click('example');
  assert.equal(all('.transfer').length, 2);
});

test('validate a new table, assign a non-participating payer, catch precision and empty selections', (t) => {
  const { click, all, d, tx, el, set, fresh } = app(t);
  fresh('小北， 小北');
  assert.match(tx('feedback'), /重复/);
  assert.equal(d.activeElement.id, 'names');
  set('names', '林夕\n小北、  张三, ');
  click('save');
  assert.equal(el('preview'), null);
  assert.ok(el('first-item'));
  assert.equal(tx('members-title'), '一起吃饭的人 3');
  click('first-item');
  click('save');
  assert.match(tx('feedback'), /项目名/);
  set('title', '打车');
  set('cost', '0.009');
  click('save');
  assert.match(tx('feedback'), /两位/);
  assert.equal(d.activeElement.id, 'cost');
  set('cost', '４８．６');
  click('select-all');
  click('save');
  assert.match(tx('feedback'), /至少/);
  all('input[name=share]')[1].click();
  all('input[name=share]')[2].click();
  assert.match(tx('selected'), /24.30/);
  click('save');
  assert.match(tx('item-0'), /林夕 垫付.*小北、张三/);
  assert.equal(all('.transfer').length, 2);
  click('share-0');
  assert.match(tx('lines-0'), /未参与.*应收 ¥48.60/);
  click('item-0');
  click('remove');
  assert.ok(el('first-item'));
  click('undo');
  assert.ok(el('item-0'));
  click('example');
  assert.ok(el('dialog').open);
  click('cancel');
  assert.ok(el('item-0'));
  click('example');
  click('dinner');
  click('save');
  assert.equal(all('.item').length, 3);
  click('undo');
  assert.equal(all('.item').length, 1);
});

test('adding does not change historical participants. Removal reindexes rows and cannot strand a payer', (t) => {
  const { all, el, click, tx, set, fresh } = app(t);
  fresh('柠檬、橙子、柚子');
  click('new-item');
  set('title', '果盘');
  set('cost', '24');
  set('payer', 2);
  all('[name=share]')[0].click();
  click('save');
  assert.match(tx('slip'), /橙子 付给 柚子¥12.00/);
  click('member-2');
  assert.equal(el('remove'), null);
  assert.match(tx('dialog'), /相关账目/);
  click('cancel');
  click('member-0');
  click('remove');
  assert.equal(all('[data-person]').length, 2);
  assert.match(tx('item-0'), /柚子 垫付.*全员均分/);
  assert.match(tx('slip'), /橙子 付给 柚子¥12.00/);
  click('add-member');
  set('name', '橙子');
  click('save');
  assert.match(tx('feedback'), /重复/);
  set('name', '梨子');
  click('save');
  assert.doesNotMatch(tx('item-0'), /梨子|全员/);
  click('member-1');
  set('name', '葡萄');
  click('save');
  assert.match(tx('item-0'), /葡萄 垫付/);
  click('new-item');
  assert.equal(all('[name=share]:checked').length, 3);
  click('cancel');
  click('share-2');
  assert.match(tx('lines-2'), /没参加/);
});

test('preview defaults to full details, printing and clipboard are explicit and short mode omits item names', async (t) => {
  const written = [];
  const { w, el, click, tx, fresh, expense } = app(t, {
    async writeText(s) {
      written.push(s);
    },
  });
  let prints = 0;
  w.print = () => prints++;
  fresh('张、王');
  expense('咖啡', 16);
  assert.equal(written.length, 0);
  click('preview');
  const full = el('draft').value;
  assert.doesNotMatch(full, /示例/);
  assert.match(full, /咖啡/);
  assert.match(full, /王 → 张  8\.00/);
  click('detail');
  const short = el('draft').value;
  assert.doesNotMatch(short, /逐笔|咖啡/);
  assert.match(short, /付款人 → 收款人/);
  assert.equal(written.length, 0);
  click('copy');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(written, [short]);
  assert.match(tx('copy-status'), /已复制/);
  click('cancel');
  assert.equal(prints, 0);
  assert.equal(w.document.querySelector('.paper-only pre').textContent, full);
  click('print');
  assert.equal(prints, 1);
});

test('blocked clipboard leaves the selected draft available. A late rejection cannot rewrite a different dialog', async (t) => {
  let reject;
  const { el, click, tx, d } = app(t, {
    writeText() {
      return new Promise((_, r) => {
        reject = r;
      });
    },
  });
  click('preview');
  click('copy');
  assert.equal(el('detail').disabled, true);
  click('cancel');
  click('new-table');
  reject(new Error('refused'));
  await new Promise((r) => setImmediate(r));
  assert.equal(d.activeElement.id, 'names');
  click('cancel');
  click('preview');
  click('copy');
  reject(new Error('refused'));
  await new Promise((r) => setImmediate(r));
  assert.match(tx('copy-status'), /长按复制/);
  assert.equal(el('draft').selectionStart, 0);
  assert.equal(el('draft').selectionEnd, el('draft').value.length);
  assert.equal(d.activeElement.id, 'draft');
});

test('an environment without any Clipboard API retains selected text', (t) => {
  const { el, click, tx } = app(t);
  click('preview');
  click('copy');
  assert.match(tx('copy-status'), /长按复制/);
  assert.equal(el('draft').selectionEnd, el('draft').value.length);
});

test('titles and names remain inert through form round trips. Cancel restores focus and discards an edit', (t) => {
  const { d, w, el, tx, all, click, set, fresh, expense } = app(t);
  fresh('<猫>、<svg/onload>');
  const name = '<img src=x onerror="1">';
  expense(name, '12.34');
  assert.equal(all('img, [onload],[onerror]').length, 0);
  assert.ok(tx('item-0').includes('<猫>'));
  click('item-0');
  assert.equal(el('title').value, name);
  set('title', '编辑还没保存');
  el('dialog').dispatchEvent(new w.Event('cancel', { cancelable: true }));
  assert.equal(d.activeElement.id, 'item-0');
  assert.ok(tx('item-0').includes(name));
  assert.ok(!el('dialog').open);
  click('member-1');
  assert.equal(el('name').value, '<svg/onload>');
  click('save');
  click('preview');
  assert.ok(el('draft').value.includes(name));
  assert.equal(all('img, [onload],[onerror]').length, 0);
});

test('automatic accessibility checks for both examples, a new table, the editor and the message dialog', async (t) => {
  const { d, w, click, fresh, expense } = app(t);
  w.eval(axe.source);
  async function checkView() {
    const { violations } = await w.axe.run(d, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      rules: { 'color-contrast': { enabled: false } },
    });
    assert.deepEqual(
      [...violations].map((v) => [v.id, v.nodes.map((n) => n.target).join(' ')]),
      [],
    );
  }
  await checkView();
  click('share-0');
  await checkView();
  click('example');
  await checkView();
  click('item-0');
  await checkView();
  click('cancel');
  fresh();
  await checkView();
  expense('餐费', '23.30');
  click('preview');
  await checkView();
});

test('full group, long summary and storage bounds remain usable', (t) => {
  const { el, tx, all, click, fresh, expense } = app(t);
  const names = Array.from({ length: 12 }, (_, i) => '朋友' + (i + 1));
  fresh(names.join('、'));
  assert.equal(el('add-member'), null);
  // Add enough items to exercise the large-message affordance without a slow bulk DOM rebuild.
  for (let i = 0; i < 13; i++) expense('一桌比较长的火锅账目' + (i + 1), '999999.99', i % 12);
  assert.equal(all('.item').length, 13);
  assert.ok(all('.compact').length);
  click('preview');
  assert.ok(el('draft').value.length > 1800);
  assert.match(tx('copy-status'), /明细较长/);
  click('detail');
  assert.ok(el('draft').value.length < 700);
  assert.doesNotMatch(tx('copy-status'), /明细较长/);
  click('cancel');
  assert.equal(el('draft'), null);
  for (let i = 0; i < 14; i++) click('undo');
  assert.equal(all('.item').length, 3);
  assert.ok(el('undo').disabled);
});
