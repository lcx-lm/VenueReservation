// utils/time.js
// 时间窗口工具：时段状态、签到签退、过期与超时释放
const { today } = require('./date.js');
const CONFIG = require('./config.js');

function pad(n) {
  return n < 10 ? '0' + n : '' + n;
}

function parseHM(hm) {
  if (!hm) return 0;
  const [h, m] = hm.split(':').map(Number);
  return h * 60 + m;
}

function formatHM(min) {
  const m = ((min % 1440) + 1440) % 1440;
  return pad(Math.floor(m / 60)) + ':' + pad(m % 60);
}

function nowMin() {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

function isEnded(dateStr, endHM) {
  if (dateStr < today()) return true;
  if (dateStr > today()) return false;
  return nowMin() >= parseHM(endHM);
}

// 当天已到开始时间的时段不可再预约，过去日期 likewise
function isSlotStarted(dateStr, startHM) {
  if (dateStr < today()) return true;
  if (dateStr > today()) return false;
  return nowMin() >= parseHM(startHM);
}

// 待使用预约超过签到宽限仍未签到，应自动释放
function shouldAutoRelease(dateStr, startHM) {
  if (dateStr < today()) return true;
  if (dateStr > today()) return false;
  return nowMin() >= parseHM(startHM) + CONFIG.noShowReleaseAfter;
}

// 签到窗口：[开始-提前量, 开始+未签到释放时间)，且不晚于预约结束
// 与 shouldAutoRelease 的半开区间保持一致：到达释放时刻即不可签到、状态推导为已释放
function canCheckIn(dateStr, startHM, endHM) {
  if (dateStr !== today()) return false;
  const now = nowMin();
  const cutoff = Math.min(parseHM(endHM), parseHM(startHM) + CONFIG.noShowReleaseAfter);
  return now >= parseHM(startHM) - CONFIG.checkInGraceBefore && now < cutoff;
}

// 使用中预约超过结束时间且超过签退宽限，应自动完成
function shouldAutoComplete(dateStr, endHM) {
  if (dateStr < today()) return true;
  if (dateStr > today()) return false;
  return nowMin() >= parseHM(endHM) + CONFIG.checkOutGraceAfter;
}

// 签退窗口：[结束时间, 结束时间+宽限)，不能提前签退
// 与 shouldAutoComplete 的半开区间保持一致：到达自动完成时刻即不可再签退
function canCheckOut(dateStr, endHM) {
  if (dateStr !== today()) return false;
  const now = nowMin();
  const end = parseHM(endHM);
  return now >= end && now < end + CONFIG.checkOutGraceAfter;
}

function minutesUntilStart(dateStr, startHM) {
  if (dateStr < today()) return -99999;
  if (dateStr > today()) return 99999;
  return parseHM(startHM) - nowMin();
}

module.exports = {
  parseHM,
  formatHM,
  nowMin,
  isEnded,
  isSlotStarted,
  shouldAutoRelease,
  shouldAutoComplete,
  canCheckIn,
  canCheckOut,
  minutesUntilStart
};
