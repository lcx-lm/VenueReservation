// utils/capacity.js
// 时段容量计算：
// - 共享场馆（自习室、篮球馆、实验室）：同一时段按各有效预约的参与人数累计占用，满员才不可约
// - 独占场馆（会议室、研讨间、练功房）：同一时段任一有效预约即占满
// 仅 pending / using 状态占用时段，且每条预约的人数对覆盖到的每个小时各计一次
const { parseHM } = require('./time.js');
const CONFIG = require('./config.js');
const lifecycle = require('./lifecycle.js');

function isOverlap(record, startMin, endMin) {
  if (!record.startTime || !record.endTime) return false;
  return startMin < parseHM(record.endTime) && parseHM(record.startTime) < endMin;
}

// 计算 [startMin, endMin) 的剩余名额
function remainingFor(startMin, endMin, records, venue) {
  const max = Number(venue && venue.maxCapacity) || 0;
  const hit = (records || []).filter(record => lifecycle.isActive(record) && isOverlap(record, startMin, endMin));
  if (venue && venue.shareMode !== 'shared') {
    return hit.length ? 0 : max;
  }
  const used = hit.reduce((sum, record) => sum + (Number(record.participants) || 0), 0);
  return Math.max(0, max - used);
}

// 计算一段连续时段（HH:mm-HH:mm）内各小时的最小剩余名额
function minRemaining(startTime, endTime, records, venue) {
  const start = parseHM(startTime);
  const end = parseHM(endTime);
  const step = CONFIG.slotHours * 60;
  let min = Number(venue && venue.maxCapacity) || 0;
  for (let t = start; t < end; t += step) {
    const remaining = remainingFor(t, Math.min(t + step, end), records, venue);
    if (remaining < min) min = remaining;
  }
  return min;
}

module.exports = {
  remainingFor,
  minRemaining
};
