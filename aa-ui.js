const BadmintonAAUI = (() => {
  const aa = BadmintonAA;
  const dialog = document.createElement('dialog');
  dialog.className = 'aa-dialog';
  dialog.setAttribute('aria-label', '球费结算助手');
  const content = document.createElement('div');
  content.className = 'sheet aa-sheet';
  dialog.append(content);
  document.addEventListener('DOMContentLoaded', () => document.body.append(dialog));
  const esc = text => String(text).replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
  const yuan = cents => (cents / 100).toFixed(2) + ' 元';
  const number = (name, value = '', step = '1', min = 0) => `<label>${name}<input type="number" min="${min}" step="${step}" value="${value}"></label>`;
  const button = (label, action) => `<button type="button" class="secondary" data-aa="${action}">${label}</button>`;
  const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${PrototypeUI.iconPath(name)}"/></svg>`;
  const sections = [['roster','到场名单','people'],['courts','场地费用','calendar'],['shuttles','羽毛球费用','shuttle'],['rules','女生优惠','ticket']];
  const types = '<option value="unknown">待确认</option><option value="male">男生</option><option value="female">女生</option>';
  function screen(name) {
    content.dataset.screen = name;
    content.querySelector('#aa-title').textContent = name === 'roster' ? '到场名单确认' : '球费结算助手';
    content.scrollTop = 0;
  }
  function resizeCompanions(row) {
    const size = Math.min(999, Math.max(0, Math.floor(Number(row.querySelector('.aa-count input').value) || 0)));
    const list = row.querySelector('.aa-companions');
    while (list.children.length > size) list.lastElementChild.remove();
    while (list.children.length < size) {
      const label = document.createElement('label');
      label.innerHTML = `同行 ${list.children.length + 1}<select>${types}</select>`;
      list.append(label);
    }
  }
  const amount = input => {
    if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})?$/.test(input.value)) throw Error('金额须为非负数，最多两位小数');
    return Math.round(Number(input.value) * 100);
  };
  const qty = input => {
    if (!input.validity.valid) throw Error('请检查数量或时长');
    return Number(input.value);
  };
  let dirty = false;
  let confirmed = false;
  let unresolved = false;
  let lastText = '';

  function group(name = '', companions = 0, type = 'unknown', review = false, ownerPresent = true) {
    const line = document.createElement('div');
    line.className = 'card aa-group aa-fields';
    line.innerHTML = `<div class="aa-group-head">
      <button type="button" class="aa-group-toggle" data-aa="edit-group" aria-expanded="false">
        <strong data-group-name></strong><output></output>
      </button>
      <div class="aa-group-side"><span data-group-state></span>
        <div class="aa-count">${button("−", "guest-minus")}${number("同行人数", companions)}${button("+", "guest-plus")}</div>
      </div></div>
      <div class="aa-group-rates"><button type="button" class="blue" data-aa="edit-group" aria-expanded="false">♂ 男生 <b data-group-male></b></button>
      <button type="button" class="green" data-aa="edit-group" aria-expanded="false">♀ 女生 <b data-group-female></b></button></div>
      <div class="aa-fields aa-group-editor" hidden><label>报名昵称<input maxlength="40" value="${esc(name)}"></label>
      <label><input type="checkbox" data-owner-present ${ownerPresent ? "checked" : ""}> 本人到场</label><label data-owner-type>报名人本人<select>${types}</select></label><div class="aa-companions"></div>
      ${review ? '<p class="error">接龙标记或同名资料需核对</p>' : ''}${button('移除此组', 'remove')}</div>`;
    line.querySelector('select').value = type;
    line.querySelector('.aa-count input').max = 999;
    resizeCompanions(line);
    content.querySelector('#aa-roster').append(line);
    confirmed = false;
  }

  function court() {
    const row = document.createElement('div');
    row.className = 'card aa-court aa-fields';
    row.innerHTML = '<label>场地名称<input></label><label>计费方式<select><option value="direct">直接金额</option><option value="hours">小时计费</option><option value="clock">按开始结束时间</option></select></label>' +
      number('直接金额（元）', '', '0.01') + number('每小时（元）', '', '0.01') + number('时长（小时）', 1, 'any') + number('片数', 1, '1', 1) +
      '<label>开始<input type="time"></label><label>结束<input type="time"></label><label><input type="checkbox"> 确认异常时段</label>' + '<output></output>' + button('移除此场地', 'remove');
    content.querySelector('#aa-courts').append(row);
  }

  function shuttle() {
    const row = document.createElement('div');
    row.className = 'card aa-shuttle aa-fields';
    row.innerHTML = '<label>品牌及型号<input></label><label>计费方式<select><option value="tube">按筒</option><option value="unit">按单只</option></select></label>' +
      number('筒价（元）', '', '0.01') + number('每筒数量', 12, '1', 1) + number('单只价格（元）', '', '0.01') +
      number('使用只数', 0) + '<div class="row">' + button('−1 只', 'minus') + button('+1 只', 'plus') + '</div>' + '<output></output>' + button('移除此型号', 'remove');
    content.querySelector('#aa-shuttles').append(row);
  }

  function update() {
    const q = selector => content.querySelector(selector);
    const output = q('#aa-result');
    const detailsOpen = ['#aa-result', '#aa-final-result'].map(selector =>
      Boolean(q(selector + ' details')?.open));
    const confirmButton = q('[data-aa="confirm"]');
    const confirmHint = q('#aa-confirm-hint');
    confirmButton.disabled = true;
    confirmHint.textContent = '';
    lastText = '';
    let pending = 0;
    try {
      const quick = q('#aa-mode').value === 'quick';
      q('[data-aa="review"]').hidden = !unresolved;
      for (const preset of content.querySelectorAll('.aa-discounts button')) {
        const active = Number(preset.dataset.aa.slice(9)) === Number(q('#aa-discount').value);
        preset.setAttribute('aria-pressed', active);
      }
      let courts = 0, shuttles = 0;
      for (const row of content.querySelectorAll('.aa-court')) {
        const [, direct, hourly, hours, clips, start, end, checked] = row.querySelectorAll('input');
        const mode = row.querySelector('select').value;
        for (const [field, show] of [[direct, mode === 'direct'], [hourly, mode !== 'direct'], [hours, mode === 'hours'], [clips, mode !== 'direct'], [start, mode === 'clock'], [end, mode === 'clock'], [checked, mode === 'clock']]) field.parentElement.hidden = !show;
        let minutes = 0;
        if (mode === 'clock') {
          const span = aa.minutesBetween(start.value, end.value);
          if (span.needsReview && !checked.checked) throw Error('请核对异常场地时段');
          minutes = span.minutes || 1440;
        } else if (mode === 'hours') minutes = Math.round(qty(hours) * 60);
        const subtotal = mode === 'direct' ? aa.courtCost({ mode, amount: amount(direct) }) :
          aa.courtCost({ hourly: amount(hourly), minutes, courts: qty(clips) });
        courts += subtotal;
        row.querySelector('output').textContent = yuan(subtotal) + (minutes ? ' · ' + minutes + ' 分钟' : '');
      }
      for (const row of content.querySelectorAll('.aa-shuttle')) {
        const [, tubePrice, units, unitPrice, used] = row.querySelectorAll('input');
        const mode = row.querySelector('select').value;
        for (const [field, show] of [[tubePrice, mode === 'tube'], [units, mode === 'tube'], [unitPrice, mode === 'unit']]) field.parentElement.hidden = !show;
        const subtotal = aa.shuttleCost(mode === 'unit' ? { mode, unitPrice: amount(unitPrice), used: qty(used) } :
          { mode, tubePrice: amount(tubePrice), units: qty(units), used: qty(used) });
        shuttles += subtotal;
        row.querySelector('output').textContent = yuan(subtotal);
      }
      q('#aa-courts-sum').textContent = yuan(courts);
      q('#aa-shuttles-sum').textContent = yuan(shuttles);
      const other = amount(q('#aa-other input'));
      q('#aa-other-sum').textContent = yuan(other);
      let males = 0, females = 0, unknown = 0;
      const groups = [];
      if (quick) {
        const [m, f] = q('#aa-quick').querySelectorAll('input');
        males = qty(m); females = qty(f);
      } else {
        for (const row of content.querySelectorAll('.aa-group')) {
          const companions = row.querySelector('.aa-count input');
          const name = row.querySelector('.aa-group-editor input');
          const ownerPresent = row.querySelector('[data-owner-present]').checked;
          const ownerType = row.querySelector('[data-owner-type]');
          ownerType.hidden = !ownerPresent;
          const people = [...row.querySelectorAll('.aa-companions select')].map(select => select.value);
          if (ownerPresent) people.unshift(ownerType.querySelector('select').value);
          const m = people.filter(type => type === 'male').length;
          const f = people.filter(type => type === 'female').length;
          const size = qty(companions) + Number(ownerPresent);
          const pending = size - m - f;
          row.querySelector('[data-group-name]').textContent = name.value.trim() || '临时报名人';
          row.querySelector('output').textContent = `本人 ${Number(ownerPresent)} 人 · 同行 ${qty(companions)} 人\n共 ${size} 人（男 ${m} · 女 ${f}）`;
          const state = row.querySelector('[data-group-state]');
          state.textContent = pending ? `待确认 ${pending} 人` : unresolved ? '待核对' : '✓ 已确认';
          state.className = pending || unresolved ? 'muted' : 'green';
          row.querySelector('[data-group-male]').textContent = `${m} 人`;
          row.querySelector('[data-group-female]').textContent = `${f} 人`;
          groups.push({ name: name.value.trim(), m, f, size });
          males += m; females += f; unknown += pending;
        }
      }
      q('#aa-roster-sum').textContent = `${males + females + unknown} 人`;
      q('#aa-roster-count').innerHTML = `<span>到场人数<strong>${males + females + unknown} 人</strong></span><span class="blue">男生<strong>${males} 人</strong></span><span class="green">女生<strong>${females} 人</strong></span>`;
      q('#aa-rules-sum').textContent = yuan(amount(q('#aa-discount')));
      q('#aa-home-courts').textContent = yuan(courts);
      q('#aa-home-shuttles').textContent = yuan(shuttles);
      q('#aa-home-roster').textContent = `${males + females + unknown} 人（男 ${males} · 女 ${females}）`;
      q('#aa-home-rules').textContent = q('#aa-rules-sum').textContent;
      const cost = courts + shuttles + other;
      const eligible = quick || (!unknown && !unresolved && groups.every(group => group.name && group.size));
      const reasons = [];
      if (!groups.length) reasons.push('请先添加报名人');
      if (unknown) reasons.push(`还有 ${unknown} 人待确认，请点对应组卡选择收费类型`);
      if (unresolved) reasons.push('请核对接龙备注后，点击「已人工处理未识别内容」');
      if (groups.some(group => !group.size)) reasons.push('请移除零人组或补充实际到场人员');
      if (groups.some(group => !group.name)) reasons.push('请补填报名昵称');
      confirmHint.textContent = quick ? '' : reasons.join('。');
      confirmButton.disabled = !eligible || !groups.length;
      if (!quick && unknown) {
        pending = unknown;
        const estimate = aa.split(cost, males + unknown, females, amount(q('#aa-discount')), q('#aa-round').value);
        output.textContent = `预估（待确认按男生档）\n实际总费用 ${yuan(cost)}\n待确认 ${unknown} 人 · 预估应收 ${yuan(estimate.receivable)}`;
        return;
      }
      const r = aa.split(cost, males, females, amount(q('#aa-discount')), q('#aa-round').value);
      const line = (label, total, rate, extra) => total ? `${label} ${total} 人 · 每人 ${yuan(rate)}${extra ? `，其中 ${extra} 人各加 0.01 元` : ''}` : `${label} 0 人`;
      const summary = [`实际总费用 ${yuan(cost)} · 共 ${males + females} 人`, line('男生', males, r.male, r.maleExtra),
        line('女生', females, r.female, r.femaleExtra), `实际女生优惠 ${yuan(r.discount)}`, `合计应收 ${yuan(r.receivable)} · 结算差额 ${yuan(r.difference)}`];
      let maleExtra = r.maleExtra, femaleExtra = r.femaleExtra;
      const details = groups.map(({ name, m, f }) => {
        const dx = Math.min(maleExtra, m), dy = Math.min(femaleExtra, f);
        maleExtra -= dx; femaleExtra -= dy;
        return `${name || '未命名'}组 ${yuan(m * r.male + f * r.female + dx + dy)}`;
      });
      const ready = eligible && (quick || confirmed);
      output.innerHTML = `<div class="row"><strong>总费用</strong><b class="aa-total blue">${yuan(cost)}</b></div>
        ${ready ? '' : '<p class="muted">预估 · 请确认名单</p>'}
        <div class="aa-rates"><div class="blue">${esc(line('男生', males, r.male, r.maleExtra))}</div><div class="green">${esc(line('女生', females, r.female, r.femaleExtra))}</div></div>
        <div class="aa-totals"><span>应收<strong>${yuan(r.receivable)}</strong></span><span>结算差额<strong class="green">${yuan(r.difference)}</strong></span></div>
        ${details.length ? `<details class="aa-result-groups"><summary>分组明细（${details.length} 组）</summary>
        ${details.map(detail => `<p class="muted">${esc(detail)}</p>`).join('')}</details>` : ''}`;
      if (ready) lastText = [...summary, ...(q('#aa-copy-mode').value === 'detail' ?
        [`场地 ${yuan(courts)} · 羽毛球 ${yuan(shuttles)} · 其他 ${yuan(other)}`, ...details] : [])].join('\n');
    } catch (error) {
      if (confirmButton.disabled && !confirmHint.textContent) confirmHint.textContent = error.message;
      output.textContent = (pending ? `预估 · 待确认 ${pending} 人\n` : '') + error.message;
    } finally {
      q('[data-aa="copy"]').disabled = !lastText;
      q('#aa-final-result').innerHTML = output.innerHTML;
      ['#aa-result', '#aa-final-result'].forEach((selector, index) => {
        const groupDetails = q(selector + ' details');
        if (groupDetails) groupDetails.open = detailsOpen[index];
      });
      q('[data-aa="copy-final"]').disabled = !lastText;
    }
  }

  function reset() {
    dirty = false;
    content.replaceChildren();
    confirmed = false;
    unresolved = false;
    lastText = '';
  }

  function open() {
    if (dialog.open) return;
    if (content.hasChildNodes()) {
      dialog.showModal();
      update();
      return;
    }
    const steps = `<nav class="aa-steps" aria-label="结算步骤">${[['courts','① 场地费用'],['shuttles','② 羽毛球费用'],['rules','③ 收费规则及结算']].map(([id,label]) => button(label, 'show-' + id)).join('')}</nav>`;
    content.innerHTML = `<header class="aa-heading"><button type="button" class="link" data-aa="back" aria-label="返回">〈</button><h2 id="aa-title">球费结算助手</h2></header>
      <section class="aa-screen" data-panel="home">
        <div class="aa-mode"><button class="primary" data-aa="mode-roster" aria-pressed="true">微信接龙结算</button><button class="secondary" data-aa="mode-quick" aria-pressed="false">极速计算</button></div>
        <select id="aa-mode" hidden><option value="roster">微信接龙结算</option><option value="quick">极速计算</option></select>
        <button type="button" class="card aa-entry" data-aa="import">${icon('clipboard')}<span><strong>导入微信接龙</strong><small>粘贴微信群接龙文案，识别到场名单</small></span>${icon('chevron')}</button>
        <div id="aa-quick" class="card aa-fields" hidden>${number('男生人数', 0)}${number('女生人数', 0)}</div>
        <div class="card aa-menu">${sections.map(([id,label,glyph]) => `<button class="aa-menu-row" type="button" data-aa="show-${id}">${icon(glyph)}<strong>${label}</strong><span id="aa-home-${id}"></span>${icon('chevron')}</button>`).join('')}</div>
        <section class="card"><output id="aa-result"></output></section>
        <button class="primary wide" data-aa="copy">${icon('clipboard')} 复制结算清单</button>
      </section>
      <section class="aa-screen aa-import-panel" data-panel="import"><div class="aa-fields">
        <div class="row"><h2>导入微信接龙</h2><button class="link" data-aa="show-home" aria-label="关闭导入">×</button></div>
        <p class="muted">粘贴微信群中的接龙内容，支持常见的「+N」加入格式。</p>
        <div id="aa-import"><textarea rows="10" maxlength="20000" aria-label="微信接龙文本" placeholder="粘贴接龙内容"></textarea></div>
        <p id="aa-parse-note" role="status"></p>
        <button class="primary wide" data-aa="parse">识别接龙名单</button></div>
      </section>
      <section class="aa-screen" data-panel="roster">
        <div id="aa-roster-count" class="card aa-roster-count"></div><span id="aa-roster-sum" hidden></span>
        <p id="aa-review-note" class="error" role="status"></p>
        <div id="aa-roster" class="aa-fields"></div>
        ${button('增加临时报名人', 'group')}${button('已人工处理未识别内容', 'review')}
        <p id="aa-confirm-hint" class="muted" role="status"></p><button class="primary wide" data-aa="confirm" aria-describedby="aa-confirm-hint">确认名单</button>
      </section>
      <section class="aa-screen" data-panel="courts">${steps}<div id="aa-courts" class="aa-fields"></div>
        ${button('＋ 添加场地', 'court')}<div class="card row">小计 <strong class="green" id="aa-courts-sum"></strong></div>
        <button class="primary wide" data-aa="show-shuttles">保存场地</button>
      </section>
      <section class="aa-screen" data-panel="shuttles">${steps}<div id="aa-shuttles" class="aa-fields"></div>
        ${button('＋ 添加其他型号', 'shuttle')}<div class="card row">合计 <strong class="green" id="aa-shuttles-sum"></strong></div>
        <button class="primary wide" data-aa="show-rules">下一步：收费规则</button>
      </section>
      <section class="aa-screen" data-panel="rules">${steps}
        <div class="card aa-fields" id="aa-other">${number('其他金额（元）', 0, '0.01')}<label>说明<input></label><output id="aa-other-sum" hidden></output></div>
        <div class="card aa-fields"><h2>女生每人少付</h2><div class="aa-discounts">${[0,3,5,10].map(value => button(value + ' 元', 'discount-' + value)).join('')}</div>
        <label>自定义（元）<input id="aa-discount" type="number" min="0" step="0.01" value="5"></label><output id="aa-rules-sum" hidden></output></div>
        <label class="card">收费方式<select id="aa-round"><option value="exact">精确到分</option><option value="ceil">向上取整（保持优惠差额）</option><option value="ceilBoth">男女分别按元向上</option></select></label>
        <section class="card" id="aa-final-result"></section>
        <label>复制文案<select id="aa-copy-mode"><option value="simple">简洁</option><option value="detail">明细</option></select></label>
        <button class="primary wide" data-aa="copy-final">${icon('clipboard')} 复制微信群结算清单</button>
      </section>
      <textarea id="aa-manual" aria-label="手动复制结算清单" readonly hidden></textarea><p id="aa-status" role="status"></p>`;
    screen('home');
    dialog.showModal();
    update();
  }

  content.addEventListener('input', event => {
    dirty = true;
    const row = event.target.closest('.aa-group');
    if (row) {
      confirmed = false;
      if (event.target.closest('.aa-count')) resizeCompanions(row);
    }
    content.querySelector('#aa-quick').hidden = content.querySelector('#aa-mode').value !== 'quick';
    update();
  });
  content.addEventListener('click', async event => {
    const target = event.target.closest('[data-aa]');
    if (!target) return;
    const action = target.dataset.aa;
    if (/^(parse|review|group|court|shuttle|remove|guest-minus|guest-plus|minus|plus|discount-\d+|mode-\w+)$/.test(action)) dirty = true;
    const q = selector => content.querySelector(selector);
    const status = q('#aa-status');
    try {
      if (action === 'back') {
        if (content.dataset.screen === 'home') return dialog.close();
        screen('home');
      }
      if (action.startsWith('show-')) screen(action.slice(5));
      if (action.startsWith('mode-')) {
        const mode = action.slice(5);
        q('#aa-mode').value = mode;
        const quick = mode === 'quick';
        q('#aa-quick').hidden = !quick;
        q('[data-aa="import"]').hidden = quick;
        q('[data-aa="show-roster"]').hidden = quick;
        for (const option of content.querySelectorAll('.aa-mode button')) {
          const active = option === target;
          option.className = active ? 'primary' : 'secondary';
          option.setAttribute('aria-pressed', active);
        }
      }
      if (action === 'import') {
        screen('import');
        q('#aa-import textarea').focus();
      }
      if (action === 'parse') {
        const input = q('#aa-import textarea');
        const parsed = aa.parseRoster(input.value);
        if (q('.aa-group') && !window.confirm('要替换当前报名名单吗？')) return;
        content.querySelectorAll('.aa-group').forEach(row => row.remove());
        for (const row of parsed.groups) group(row.name, row.companions, row.suggestedType, row.review, row.ownerPresent);
        unresolved = parsed.unresolved.length > 0 || parsed.groups.some(row => row.review);
        confirmed = false;
        q('#aa-parse-note').textContent = [`识别 ${parsed.groups.length} 组，共 ${parsed.total} 人`, ...parsed.unresolved].join('\n');
        const grouped = parsed.groups.filter(row => row.merged).map(row =>
          `${row.name} · 暂按一组 ${row.total} 人，请核对是否为同名球友\n${row.source}`);
        q('#aa-review-note').textContent = unresolved ? [q('#aa-parse-note').textContent, ...grouped].join('\n') : '';
        input.value = '';
        screen('roster');
      }
      if (action === 'review') {
        unresolved = false;
        q('#aa-review-note').textContent = '';
      }
      if (action === 'guest-minus' || action === 'guest-plus') {
        const row = target.closest('.aa-group');
        const input = row.querySelector('.aa-count input');
        input.value = Math.max(0, Math.min(999, Number(input.value) + (action === 'guest-plus' ? 1 : -1)));
        confirmed = false;
        resizeCompanions(row);
      }
      if (action === 'edit-group' || action === 'group') {
        if (action === 'group') group();
        const row = action === 'group' ? q('#aa-roster').lastElementChild : target.closest('.aa-group');
        const editor = row.querySelector('.aa-group-editor');
        editor.hidden = !editor.hidden;
        for (const control of row.querySelectorAll('[data-aa="edit-group"]')) control.setAttribute('aria-expanded', !editor.hidden);
        if (action === 'group') editor.querySelector('input').focus();
      }
      if (action === 'court') court();
      if (action === 'shuttle') shuttle();
      if (action === 'confirm') {
        confirmed = true;
        status.textContent = '实际到场名单已确认';
        screen('home');
      }
      if (action === 'remove') {
        const row = target.closest('.aa-group, .aa-court, .aa-shuttle');
        if (row.matches('.aa-group')) confirmed = false;
        row.remove();
      }
      if (action === 'minus' || action === 'plus') {
        const used = target.closest('.aa-shuttle').querySelectorAll('input')[4];
        used.value = Math.max(0, Number(used.value) + (action === 'plus' ? 1 : -1));
      }
      if (action.startsWith('discount-')) q('#aa-discount').value = action.slice(9);
      if (action === 'copy' || action === 'copy-final') {
        const text = lastText;
        try {
          await navigator.clipboard.writeText(text);
          if (dialog.open) status.textContent = '已复制结算清单';
        } catch {
          if (!dialog.open) return;
          const manual = q('#aa-manual');
          manual.hidden = false;
          manual.value = text;
          manual.focus();
          manual.select();
        }
      }
      update();
    } catch (error) {
      status.textContent = error.message;
    }
  });
  return { open, hasDraft: () => dirty, clear: () => { if (dialog.open) dialog.close(); reset(); } };
})();
