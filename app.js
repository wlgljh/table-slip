// The build appends this file to split.mjs inside a private closure.
const byId = (id) => document.getElementById(id);
const main = byId('main'),
  topBar = byId('top'),
  modal = byId('dialog'),
  notice = byId('notice');
const one = (selector, parent = document) => parent.querySelector(selector);
const many = (selector, parent = document) => Array.from(parent.querySelectorAll(selector));

// Only HTML made by this tag is trusted. All form data is inserted as text.
class Safe {
  constructor(html) {
    this.html = html;
  }
}
function escapeText(x) {
  if (x instanceof Safe) return x.html;
  if (Array.isArray(x)) return x.map(escapeText).join('');
  return String(x ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
function h(strings, ...values) {
  return new Safe(strings.reduce((s, v, i) => s + escapeText(values[i - 1]) + v));
}
const strokes = {
  plus: 'M12 5v14M5 12h14',
  undo: 'M9 5 3 11l6 6M3 11h11q6 0 6 6v2',
  pen: 'M4 15 15 4a2.5 2.5 0 0 1 3.5 0L20 5.5a2.5 2.5 0 0 1 0 3.5L9 20l-6 1zm9-9 5 5',
  arrow: 'M3 12h18m-6-6 6 6-6 6',
  expand: 'm6 9 6 6 6-6',
  copy: 'M8 9h12v12H8zM4 15H3V3h12v2',
  chat: 'M21 13a5 5 0 0 1-5 5h-5l-6 3v-4a5 5 0 0 1-2-4V9a5 5 0 0 1 5-5h8a5 5 0 0 1 5 5ZM8 9h8m-8 4h5',
  close: 'M6 6l12 12m0-12L6 18',
  tick: 'm5 12 4 4L19 6',
  user: 'M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M2 20q1-6 7-6 3 0 5 2m4-7v6m-3-3h6',
  sample: 'M3 8h16m-4-4 4 4-4 4m6 4H5m4-4-4 4 4 4',
  print: 'M6 8V3h12v5M6 17H3V8h18v9h-3M6 13h12v8H6zm11-2h1',
};
function icon(key) {
  return h`<svg aria-hidden="true" class="icon ${key}" viewBox="0 0 24 24" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.9" fill="none" width="18" height="18"><path d="${strokes[key]}"/></svg>`;
}

const examples = [
  {
    kind: 'dinner',
    names: ['小满', '阿川', '小鹿'],
    items: [
      { title: '晚餐', paidBy: 0, cents: 12800, who: [0, 1, 2] },
      { title: '饮料', paidBy: 1, cents: 1990, who: [1, 2] },
      { title: '回程打车', paidBy: 2, cents: 2600, who: [0, 1, 2] },
    ],
  },
  {
    kind: 'three',
    names: ['小满', '阿川', '小鹿'],
    items: ['小吃', '水果', '点心'].map((title, i) => ({
      title,
      paidBy: i,
      cents: 1000,
      who: [0, 1, 2],
    })),
  },
];
let book = examples[0],
  receipt = split(book),
  opened = null,
  historyStack = [];
let announceTimer,
  lastButton,
  dialogEpoch = 0;
function say(message) {
  clearTimeout(announceTimer);
  notice.textContent = message;
  announceTimer = setTimeout(() => {
    notice.textContent = '';
  }, 4400);
}
function focusAt(id, scroll = false) {
  const target = byId(id) || byId('new-item') || main;
  target.focus({ preventScroll: !scroll });
}
function render() {
  const { names, items, kind } = book;
  const { total, lines, transfers, people, adjusted } = receipt;
  const empty = !items.length;
  const disabled = h`disabled`;
  const tag =
    kind === 'dinner'
      ? '示例 · 聚餐'
      : kind === 'three'
        ? '示例 · 三次均分'
        : kind === 'try'
          ? '已修改示例'
          : '我的账单';
  const group = (r) =>
    r.who.length === names.length
      ? '全员均分'
      : r.who.map((i) => names[i]).join('、') + ' 分摊';
  topBar.innerHTML = h`
    <button id="example" class="plain">${icon('sample')}换示例</button>
    <button id="new-table" class="primary">${icon('plus')}新开一桌</button>`.html;
  main.innerHTML = h`
    <section class="editor" aria-labelledby="members-title">
      <div class="row context">
        <span class="tag ${kind ? '' : 'own'}">${tag}</span>
        <button class="plain" id="undo" ${historyStack.length ? '' : disabled}>${icon('undo')}撤销</button>
      </div>
      <div class="row title">
        <h1 id="members-title">一起吃饭的人 <span class="count">${names.length}</span></h1>
      </div>
      <div class="members">
        ${names.map((name, i) => h`<button id="member-${i}" data-person="${i}" aria-label="编辑成员 ${name}" class="pill"><i class="dot shade-${i % 6}"></i><bdi>${name}</bdi></button>`)}
        ${names.length < MAX_PEOPLE ? h`<button id="add-member" class="pill add">${icon('user')}加人</button>` : ''}
      </div>
      <div class="row expenses">
        <h2>这桌花了什么 <span class="count">${items.length}</span></h2>
        <button class="soft" id="new-item" ${items.length < MAX_ITEMS ? '' : disabled}>${icon('plus')}记一笔</button>
      </div>
      <a class="jump" href="#slip">合计 ¥${yuan(total)} · 跳到小票 ${icon('expand')}</a>
      <div class="rows">
      ${
        empty
          ? h`<div class="empty"><strong>先记下第一笔花费</strong><p>填金额，选谁垫付、谁一起分。</p><button id="first-item" class="primary">${icon('plus')}记第一笔</button></div>`
          : lines.map(
              (r, i) => h`<button class="item" id="item-${i}" data-line="${i}">
        <span class="index" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span>
        <span class="what"><strong><bdi>${r.title}</bdi></strong><small><bdi>${names[r.paidBy]}</bdi> 垫付<span class="sep">·</span>${group(r)}</small></span>
        <span class="price">¥${yuan(r.cents)}</span>
        <span class="edit">${icon('pen')}<span class="sr">编辑第 ${i + 1} 笔</span></span>
      </button>`,
            )
      }
      </div>
      <p class="explain">${items.length === MAX_ITEMS ? '已记满 60 笔。' : ''}${kind === 'three' ? '每笔各有 1 分余数，三笔轮流分给三个人。点小票上的姓名看明细。' : kind === 'dinner' ? '试一试：点「饮料」改分摊人，看看小票怎么变。' : '点昵称改人，点账目改金额或分摊人。'}</p>
    </section>
    <section id="slip" class="slip" tabindex="-1" aria-labelledby="slip-title">
      <div class="receipt">
        <div class="row bill-top"><h2 id="slip-title">这桌合计</h2><span>${names.length} 人 <span class="sep">·</span> ${items.length} 笔</span></div>
        <div class="amount ${total >= 100000000 ? 'long' : ''}"><span>¥</span>${yuan(total)}</div>
        ${
          !empty
            ? h`<section class="settle" aria-labelledby="settle-title">
          <h3 id="settle-title">${transfers.length ? '抵扣垫付后，建议这样补差' : '无需补差'}</h3>
          ${transfers.length ? transfers.map((m) => h`<div class="transfer ${[...names[m.from], ...names[m.to]].length > 8 || m.cents >= 100000000 ? 'wide' : ''}"><span class="names"><bdi>${names[m.from]}</bdi><span class="direction">${icon('arrow')}<span class="sr"> 付给 </span></span><bdi>${names[m.to]}</bdi></span><strong>¥${yuan(m.cents)}</strong></div>`) : h`<p>每个人垫付的金额正好等于自己的分摊。</p>`}
        </section>
        <table class="shares ${total >= 100000000 ? 'compact' : ''}">
          <caption class="sr">每人的分摊和垫付，单位元</caption>
          <thead><tr><th scope="col">成员 · 点开核对</th><th scope="col">应摊</th><th scope="col">已垫</th></tr></thead>
          <tbody>${people.map((p) => personRows(p))}</tbody>
        </table>
        ${adjusted ? h`<details id="rounding"><summary>${adjusted} 笔有余数，多的几分给了谁？</summary><p>先算每个人整桌应摊多少，再把零头分回各笔。每个人的合计与精确值相差不到 1 分，每笔相加等于原价。相同条件按成员顺序优先。</p><p>改动一笔后，其他几笔的尾数也可能跟着调整。</p></details>` : ''}
        <div class="output"><button id="preview" class="primary">${icon('chat')}预览群消息</button><button id="print" class="outline" aria-label="打印小票" title="打印小票">${icon('print')}</button></div>
        <p class="note">只生成文字，由你决定是否发送。</p>`
            : h`<div class="zero">记账后，这里会列出每人的分摊和垫付。</div>`
        }
        <div class="paper-only"><pre>${book.kind ? '【示例账单】\n' : ''}${empty ? '' : draftOf(receipt, true)}</pre></div>
      </div>
    </section>
  `.html;
}
function personRows(p) {
  const active = opened === p.id;
  const related = receipt.lines
    .map((r, i) => ({ ...r, i }))
    .filter((r) => r.shares[p.id] != null || r.paidBy === p.id);
  return h`<tr class="person">
    <th scope="row"><button type="button" aria-controls="lines-${p.id}" aria-expanded="${active}" id="share-${p.id}" data-share="${p.id}"><bdi>${p.name}</bdi>${icon('expand')}</button></th>
    <td>${yuan(p.share)}</td><td>${yuan(p.paid)}</td>
  </tr>
  <tr id="lines-${p.id}" class="specific" ${active ? '' : h`hidden`}><td colspan="3">
    ${
      related.length
        ? related.map(
            (r) => h`<div class="part">
      <span><bdi>${r.title}</bdi>${r.paidBy === p.id ? h`<small> · 垫 ¥${yuan(r.cents)}</small>` : ''}</span>
      <span>${r.shares[p.id] == null ? '未参与' : '摊 ¥' + yuan(r.shares[p.id])}</span>
    </div>`,
          )
        : h`<p>还没参加任何一笔。</p>`
    }
    <p class="net">${!p.balance ? '刚好抵消' : (p.balance > 0 ? '应收' : '应补') + ' ¥' + yuan(Math.abs(p.balance))}</p>
  </td></tr>`;
}

function dismiss(restore = true) {
  dialogEpoch++;
  modal.close();
  modal.innerHTML = '';
  if (restore) focusAt(lastButton);
}
function show(title, content, handle, submit, initial, extra = null) {
  lastButton = document.activeElement?.id;
  dialogEpoch++;
  notice.textContent = '';
  modal.innerHTML = h`
    <form id="edit-form" autocomplete="off" novalidate>
      <div class="row head"><h2 id="dialog-title">${title}</h2><button class="plain square" type="button" id="dismiss" aria-label="关闭">${icon('close')}</button></div>
      ${content}
      <div class="feedback" id="feedback" role="alert"></div>
      <div class="actions">${submit ? extra : null}
        <button type="button" id="cancel" class="outline">${submit ? '取消' : '关闭'}</button>
        ${submit ? h`<button class="primary" id="save" type="submit">${submit}</button>` : extra}
      </div>
    </form>
  `.html;
  byId('cancel').onclick = byId('dismiss').onclick = () => dismiss();
  byId('edit-form').onsubmit = (event) => {
    event.preventDefault();
    try {
      handle?.();
    } catch (error) {
      warn(error.message);
    }
  };
  modal.showModal();
  focusAt(initial);
}
function warn(message, field) {
  byId('feedback').textContent = message;
  if (field) byId(field).focus();
}
modal.addEventListener('cancel', (event) => {
  event.preventDefault();
  dismiss();
});

function apply(next, message, id = 'new-item', fresh = false) {
  const checked = split(next);
  if (modal.open) dismiss(false);
  historyStack.push(book);
  if (historyStack.length > 30) historyStack.shift();
  book = next;
  if (!fresh && book.kind) book = { ...next, kind: 'try' };
  receipt = checked;
  opened = null;
  render();
  focusAt(id, true);
  say(message);
}
function newTable() {
  show(
    '新开一桌',
    h`
    <label for="names">这桌都有谁？</label>
    <textarea id="names" rows="3" placeholder="例如 小满、阿川、小鹿" aria-describedby="name-info"></textarea>
    <p class="guide" id="name-info">用顿号、逗号或换行隔开，2 到 12 人。</p>
    <div class="warning">当前${book.kind ? '示例' : ''}账单将被替换，打开本页期间可撤销。</div>`,
    () => {
      try {
        const names = namesOf(
          byId('names')
            .value.split(/[\n、,，;；]/)
            .map((s) => s.trim())
            .filter(Boolean),
        );
        apply({ names, items: [] }, '新桌已开，先记一笔吧。', 'first-item', true);
      } catch (e) {
        warn(e.message, 'names');
      }
    },
    '开桌',
    'names',
  );
}
function sample() {
  const target = book.kind === 'dinner' ? examples[1] : examples[0];
  function loadSample(row) {
    apply(row, '已切换示例，可以直接修改。', 'example', true);
  }
  if (book.kind === 'dinner' || book.kind === 'three') return loadSample(target);
  show(
    '试一张示例账单',
    h`<p>会替换正在编辑的账单。可点「撤销」回到当前这桌。</p>
    <fieldset class="choices"><legend>选择示例</legend>
    <label><input type="radio" name="example" value="0" id="dinner" checked>聚餐 · 饮料只算两人</label>
    <label><input type="radio" name="example" value="1">均分 · 三笔 10 元，三人轮流垫</label></fieldset>`,
    () => loadSample(examples[Number(one('input:checked', modal).value)]),
    '替换并查看',
    'dinner',
  );
}
function member(id) {
  const isNew = id == null;
  const old = isNew ? '' : book.names[id];
  const touched = book.items.filter((r) => r.paidBy === id || r.who.includes(id));
  const reason = isNew
    ? ''
    : book.names.length <= 2
      ? '一桌至少保留 2 人。'
      : touched.length
        ? '这位成员还在 ' + touched.length + ' 笔中垫付或分摊。先编辑相关账目，再移除。'
        : '';
  show(
    isNew ? '加一位朋友' : '编辑成员',
    h`
    <label for="name">昵称</label><input id="name" type="text" placeholder="最多 12 个字" value="${old}">
    <p class="guide">${isNew ? '之前的账目保持原样。新记一笔时，默认全员参加。' : '改名会同步更新整桌账单。'}</p>
    ${reason ? h`<p class="guide">${reason}</p>` : ''}`,
    () => {
      const names = book.names.slice();
      const index = isNew ? names.length : id;
      names[index] = byId('name').value;
      try {
        apply(
          { ...book, names: namesOf(names) },
          isNew ? '已加人，旧账没有变化。' : '昵称已更新。',
          'member-' + index,
        );
      } catch (e) {
        warn(e.message, 'name');
      }
    },
    isNew ? '加人' : '保存',
    'name',
    isNew || reason
      ? null
      : h`<button type="button" id="remove" class="danger plain">移除成员</button>`,
  );
  if (!isNew && !reason)
    byId('remove').onclick = () => {
      const shift = (x) => (x > id ? x - 1 : x);
      const items = book.items.map((row) => ({
        ...row,
        paidBy: shift(row.paidBy),
        who: row.who.map(shift),
      }));
      apply(
        { ...book, names: book.names.filter((_, i) => i !== id), items },
        '已移除成员，可以撤销。',
        'add-member',
      );
    };
}
function item(index) {
  const isNew = index == null;
  const { items, names } = book;
  const current = isNew ? { title: '', paidBy: 0, who: names.map((_, i) => i) } : items[index];
  show(
    isNew ? '记一笔' : '修改第 ' + (index + 1) + ' 笔',
    h`
    <div class="fields">
      <div><label for="title">花在哪里</label><input id="title" type="text" placeholder="例如 晚餐" value="${current.title}"></div>
      <div><label for="cost">金额（元）</label><input id="cost" type="text" inputmode="decimal" placeholder="0.00" value="${isNew ? '' : yuan(current.cents)}"></div>
    </div>
    <label for="payer">谁垫付的？</label>
    <select id="payer">${names.map((name, i) => h`<option value="${i}" ${i === current.paidBy ? h`selected` : ''}>${name}</option>`)}</select>
    <fieldset><legend>谁一起分？</legend>
      <div class="row pick"><span id="selected" aria-live="polite"></span><button type="button" class="plain" id="select-all">全选</button></div>
      <div class="checks">${names.map((name, i) => h`<label class="box"><input type="checkbox" name="share" value="${i}" ${current.who.includes(i) ? h`checked` : ''}><bdi>${name}</bdi></label>`)}</div>
      <p class="guide">不参加的人取消勾选，垫付人也可以不分。</p>
    </fieldset>`,
    () => {
      let title, cents;
      try {
        title = label(byId('title').value);
      } catch (e) {
        return warn(e.message, 'title');
      }
      try {
        cents = parseAmount(byId('cost').value);
      } catch (e) {
        return warn(e.message, 'cost');
      }
      const who = selected();
      if (!who.length) {
        warn('至少选择一位分摊人。');
        picks[0].focus();
        return;
      }
      const row = { title, cents, paidBy: Number(byId('payer').value), who };
      const updated = items.slice();
      const id = isNew ? items.length : index;
      updated[id] = row;
      apply(
        { ...book, items: updated },
        isNew ? '已记下这一笔。' : '小票已重新计算。',
        'item-' + id,
      );
    },
    isNew ? '记到小票' : '保存',
    'title',
    isNew ? null : h`<button type="button" class="plain danger" id="remove">删除这笔</button>`,
  );
  const picks = many('input[name="share"]', modal);
  const selected = () => picks.filter((x) => x.checked).map((x) => Number(x.value));
  function refresh() {
    const count = selected().length;
    let hint = count + ' / ' + names.length + ' 人分摊';
    if (count && byId('cost').value) {
      try {
        const cents = parseAmount(byId('cost').value);
        const low = Math.floor(cents / count),
          high = Math.ceil(cents / count);
        hint += ' · 每人 ¥' + yuan(low) + (low === high ? '' : '–' + yuan(high));
      } catch {
        /* Save shows a precise validation message. */
      }
    }
    byId('selected').textContent = hint;
    byId('select-all').textContent = count === names.length ? '清空选择' : '全选';
  }
  byId('cost').oninput = refresh;
  picks.forEach((x) => {
    x.onchange = refresh;
  });
  byId('select-all').onclick = () => {
    const flag = selected().length !== names.length;
    picks.forEach((x) => {
      x.checked = flag;
    });
    refresh();
  };
  if (!isNew)
    byId('remove').onclick = () => {
      const remaining = items.filter((_, i) => i !== index);
      apply(
        { ...book, items: remaining },
        '已删除这笔，可以撤销。',
        remaining.length ? 'item-' + Math.min(index, remaining.length - 1) : 'first-item',
      );
    };
  refresh();
}

function preview() {
  show(
    '预览群消息',
    h`
    <div class="row option"><label for="detail"><input id="detail" type="checkbox" checked>附上逐笔明细</label><span id="length"></span></div>
    <textarea id="draft" aria-label="群消息文字" readonly rows="12" spellcheck="false"></textarea>
    <p class="guide">${book.kind ? '你现在用的是示例。' : ''}核对后手动粘贴，确认收件人再发送。</p>
    <div id="copy-status" role="status" aria-live="polite"></div>`,
    null,
    '',
    'copy',
    h`<button type="button" class="primary" id="copy">${icon('copy')}复制文字</button>`,
  );
  const text = byId('draft'),
    detail = byId('detail'),
    button = byId('copy'),
    result = byId('copy-status');
  function fill() {
    text.value = (book.kind ? '【示例账单】\n' : '') + draftOf(receipt, detail.checked);
    text.scrollTop = 0;
    byId('length').textContent = [...text.value].length + ' 字符';
    result.textContent =
      detail.checked && text.value.length > 1800
        ? '明细较长，取消勾选可只复制总额和补差。'
        : '';
  }
  detail.onchange = fill;
  button.onclick = async () => {
    const epoch = dialogEpoch;
    detail.disabled = button.disabled = true;
    try {
      await navigator.clipboard.writeText(text.value);
      if (dialogEpoch === epoch) result.textContent = '已复制。打开群聊，粘贴后再确认。';
    } catch {
      if (dialogEpoch === epoch) {
        text.focus();
        text.select();
        text.setSelectionRange(0, text.value.length);
        result.textContent = '自动复制不可用。已选中文字，请用 Ctrl+C、⌘C 或长按复制。';
      }
    } finally {
      detail.disabled = button.disabled = false;
    }
  };
  fill();
}
function inspect(id) {
  const set = (n, on) => {
    byId('lines-' + n).hidden = !on;
    byId('share-' + n).setAttribute('aria-expanded', String(on));
  };
  const close = opened === id;
  if (opened != null) set(opened, false);
  opened = close ? null : id;
  if (!close) set(id, true);
}
function click(event) {
  const el = event.target.closest('button');
  if (!el || el.disabled) return;
  if (el.dataset.share != null) return inspect(Number(el.dataset.share));
  if (el.dataset.line != null) return item(Number(el.dataset.line));
  if (el.dataset.person != null) return member(Number(el.dataset.person));
  switch (el.id) {
    case 'example':
      return sample();
    case 'new-table':
      return newTable();
    case 'new-item':
    case 'first-item':
      return item();
    case 'add-member':
      return member();
    case 'print':
      return window.print();
    case 'preview':
      return preview();
    case 'undo':
      if (!historyStack.length) return;
      book = historyStack.pop();
      opened = null;
      receipt = split(book);
      render();
      focusAt(historyStack.length ? 'undo' : 'new-item', true);
      say('已撤销上一步。');
  }
}
main.addEventListener('click', click);
topBar.addEventListener('click', click);
render();
