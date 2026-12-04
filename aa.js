(function (root) {
  'use strict';
  const integer = (value, min, max) => {
    if (!Number.isSafeInteger(value) || value < min || value > max) throw RangeError('数值超出允许范围');
    return value;
  };
  const money = value => integer(value, 0, 100000000);
  const count = value => integer(value, 0, 1000);
  const roundedRatio = (numerator, denominator) => Math.floor((numerator + denominator / 2) / denominator);

  function minutesBetween(start, end) {
    function minute(time) {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw RangeError('请填写有效的开始及结束时间');
      return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
    }
    const delta = (minute(end) - minute(start) + 1440) % 1440;
    return { minutes: delta, needsReview: delta === 0 || delta > 480 };
  }

  function courtCost(item) {
    if (item.mode === 'direct') return money(item.amount);
    return roundedRatio(money(item.hourly) * integer(item.minutes, 1, 1440) * integer(item.courts, 1, 1000), 60);
  }

  function shuttleCost(item) {
    const used = count(item.used);
    if (item.mode === 'unit') return money(item.unitPrice) * used;
    return roundedRatio(money(item.tubePrice) * used, integer(item.units, 1, 1000));
  }

  function split(cost, males, females, discount, mode = 'exact') {
    integer(cost, 0, 1000000000000);
    count(males);
    count(females);
    money(discount);
    const total = males + females;
    if (!total) throw RangeError('请添加实际到场人员');
    const effective = males && females ? discount : 0;
    const maleNumerator = cost + females * effective;
    const femaleNumerator = maleNumerator - total * effective;
    if (femaleNumerator < 0) throw RangeError('优惠金额过高，女生理论收费低于零');
    let male = Math.floor(maleNumerator / total);
    let female = Math.floor(femaleNumerator / total);
    let maleExtra = 0;
    let femaleExtra = 0;
    if (mode === 'exact') {
      const remainder = cost - male * males - female * females;
      // Both rates have the same remainder because their difference is integer cents.
      // Interleave tie awards proportionally between rates, then use stable roster order.
      maleExtra = roundedRatio(remainder * males, total);
      femaleExtra = remainder - maleExtra;
    } else if (mode === 'ceil' || mode === 'ceilBoth') {
      male = Math.ceil(maleNumerator / (total * 100)) * 100;
      female = mode === 'ceil' ? male - effective : Math.ceil(femaleNumerator / (total * 100)) * 100;
    } else {
      throw RangeError('收费方式无效');
    }
    const receivable = male * males + female * females + maleExtra + femaleExtra;
    return { actual_cost: cost, male, female, maleExtra, femaleExtra, receivable, difference: receivable - cost, discount: male - female };
  }

  function parseRoster(text, profiles = []) {
    if (typeof text !== 'string' || text.length > 20000) throw RangeError('接龙文本最多 20000 字符');
    const groups = [];
    const unresolved = [];
    const metadata = [];
    const label = '(?:[🌸🌷🌺🌹]|\\(女\\)|女生)';
    const leading = new RegExp('^' + label + '\\s*', 'u');
    const trailing = new RegExp('(?:[🌸🌷🌺🌹]|\\(女\\)|\\s+(?:女|女生)|女生)$', 'u');
    for (const source of text.split(/\r?\n/)) {
      const line = source.normalize('NFKC').trim();
      if (!line) continue;
      const numbered = /^(\d{1,3})\s*[.、)]\s*(.+)$/.exec(line);
      let name = numbered ? numbered[2].trim() : line;
      if (/^#接龙|^(?:时间|日期|地点|场地|费用|金额|说明|备注)\s*[:：]|^\d+号(?:场地|场)|^\d+\s*[月号元]|\d{1,2}:\d{2}|\d{4}[-/]\d{1,2}|\d+月\d+日/.test(name)) {
        (numbered ? unresolved : metadata).push(source);
        continue;
      }
      const plus = /\s*\+\s*(\d+)\s*(.*)$/.exec(name);
      if (!numbered && !plus) {
        unresolved.push(source);
        continue;
      }
      const companions = plus ? Number(plus[1]) : 0;
      if (plus) name = name.slice(0, plus.index).trim();
      const female = leading.test(name) || trailing.test(name);
      name = name.replace(leading, '').replace(trailing, '').trim();
      if (!name || name.length > 40 || /^[\d\s.]+$/.test(name) || /[+：:]/.test(name) || companions > 999) {
        unresolved.push(source);
        continue;
      }
      const matches = profiles.filter(profile => [profile.name, ...(profile.aliases || [])].some(alias => alias.normalize('NFKC').trim() === name));
      const review = Boolean(plus?.[2]) || /候补|取消|请假|替补/.test(line) || matches.length > 1;
      groups.push({ name, companions, total: companions + 1, explicitFemale: female || trailing.test(' ' + (plus?.[2] || '')),
        suggestedType: review ? 'unknown' : female ? 'female' : matches[0]?.type || 'unknown',
        companionType: 'unknown', review, source });
    }
    const byName = new Map();
    for (const group of groups) {
      const entries = byName.get(group.name) || [];
      entries.push(group);
      byName.set(group.name, entries);
    }
    const roster = [...byName.values()].flatMap(entries => {
      if (entries.length === 1) {
        const [entry] = entries;
        return [entry.companions > 0 ? { ...entry, ownerPresent: false, total: entry.companions } : entry];
      }
      // A sequence with different companion counts can describe slots within one group.
      // Identical counts alone cannot distinguish separate people with the same nickname.
      const counts = new Set(entries.map(entry => entry.companions));
      if (counts.size === 1 && counts.has(0)) {
        return entries.map(entry => ({ ...entry, review: true, suggestedType: 'unknown' }));
      }
      const companions = Math.max(...counts);
      const owner = entries.find(entry => entry.companions === 0) || entries[0];
      return [{ ...owner, companions, total: companions + 1, review: true,
        source: entries.map(entry => entry.source).join('\n'),
        merged: true }];
    });
    return { groups: roster, unresolved, metadata, total: roster.reduce((sum, group) => sum + group.total, 0) };
  }

  const api = { minutesBetween, courtCost, shuttleCost, split, parseRoster };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BadmintonAA = api;
})(globalThis);
