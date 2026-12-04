const assert = require('node:assert/strict');
const aa = require('../aa.js');
assert.equal(aa.split(30000, 6, 4, 500).male, 3200);
assert.equal(aa.split(30000, 6, 4, 500).female, 2700);
assert.equal(aa.split(53500, 8, 4, 500, 'ceil').receivable, 54400);
assert.equal(aa.split(53500, 8, 4, 500).receivable, 53500);
assert.equal(aa.split(55300, 8, 4, 500, 'ceil').receivable, 55600);
assert.deepEqual(aa.minutesBetween('20:30', '00:30'), { minutes: 240, needsReview: false });
assert.equal(aa.courtCost({ hourly: 7000, minutes: 180, courts: 2 }), 42000);
assert.equal([ [15000, 6], [12000, 4], [10800, 2] ].reduce((sum, [tubePrice, used]) =>
  sum + aa.shuttleCost({ tubePrice, units: 12, used }), 0), 13300);
assert.equal(aa.shuttleCost({ tubePrice: 100, units: 3, used: 2 }), 67);
const roster = aa.parseRoster('#接龙\n今晚19:00-22:00羽毛球\n1. 猪猪🌸+3\n2、阿杰＋2\n3．小陈+1🌸\n4）老王\n5) 小林+1');
assert.equal(roster.total, 8);
assert.equal(roster.groups[0].suggestedType, 'female');
assert.equal(roster.groups[0].companionType, 'unknown');
assert.equal(roster.groups[2].review, true);
assert.equal(aa.parseRoster('1. 同名\n2. 同名').groups[0].review, true);
assert.throws(() => aa.split(0, 1, 1, 500), /优惠金额过高/);
assert.throws(() => aa.split(100, 0, 0, 0), /到场/);
let seed = 7;
function random(max) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed % max;
}
for (let trial = 0; trial < 10000; trial++) {
  const male = random(50), female = random(51) + 1;
  const discount = random(1500);
  const cost = male * discount + random(100000);
  const result = aa.split(cost, male, female, discount);
  assert.equal(result.male * male + result.female * female + result.maleExtra + result.femaleExtra, cost);
  assert(result.maleExtra >= 0 && result.maleExtra <= male);
  assert(result.femaleExtra >= 0 && result.femaleExtra <= female);
}
console.log('球费计算及接龙解析测试通过，含 10000 组随机精确分摊');

const slots = aa.parseRoster('1. 合成甲\n2. 合成甲+1\n3. 合成甲＋2');
assert.equal(slots.groups.length, 1);
assert.equal(slots.total, 3);
assert.equal(slots.groups[0].companions, 2);
assert.equal(slots.groups[0].companionType, 'unknown');
assert.equal(slots.groups[0].source.split('\n').length, 3);
assert.equal(aa.parseRoster('1. 合成甲+1\n2. 合成甲＋1🌹').total, 2);
assert.equal(aa.parseRoster('1. 同名\n2. 同名').groups.length, 2);

const proxy = aa.parseRoster('1. 合成代报名+ 1');
assert.equal(proxy.total, 1);
assert.equal(proxy.groups[0].ownerPresent, false);
assert.equal(proxy.groups[0].companionType, 'unknown');
assert.equal(aa.parseRoster('1. 合成甲\n2. 合成甲+1').total, 2);

for (const count of [1, 2, 3, 12]) {
  const result = aa.parseRoster(`1. 合成球友＋ ${count}`);
  assert.equal(result.total, count);
  assert.equal(result.groups[0].ownerPresent, false);
}
