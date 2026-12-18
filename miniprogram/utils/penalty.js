// utils/penalty.js
// 违约（爽约 / 临近取消）统计与处罚推导：
// - 爽约：超时未签到被释放（含按当前时间推导出的超时 pending）
// - 临近取消：距开始不足 latestCancelHours 小时取消（lateCancel === true）
// 每类违约按发生时间排序，每满阈值（3 次）生成一条处罚记录并消费这组违约，
// 处罚从第 3 次违约发生时刻起算限制天数；历史处罚记录永久保留，可查触发与解除时间。
const CONFIG = require('./config.js');
const lifecycle = require('./lifecycle.js');

function pad(num) {
  return num < 10 ? '0' + num : '' + num;
}

function formatTime(stamp) {
  if (!stamp) return '';
  const d = new Date(stamp);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
    ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

// 解析预约日期 + 时间（HH:mm）为时间戳
function stampOf(dateStr, hm) {
  if (!dateStr) return 0;
  const stamp = new Date(dateStr + 'T' + (hm || '00:00') + ':00').getTime();
  return isNaN(stamp) ? 0 : stamp;
}

// 解析数据库时间字段（Date / 时间戳 / ISO 字符串）
function stampOfValue(value) {
  if (!value) return 0;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  if (typeof value === 'object' && value.$date) return new Date(value.$date).getTime();
  const stamp = new Date(String(value).replace(/-/g, '/').replace('T', ' ').replace(/\.\d+Z?$/, '')).getTime();
  return isNaN(stamp) ? 0 : stamp;
}

// 收集违约事件
function collectViolations(records) {
  const noShow = [];
  const lateCancel = [];
  (records || []).forEach(item => {
    if (!item) return;
    const status = lifecycle.effectiveStatus(item);
    if (status === 'released') {
      noShow.push({
        id: item._id || '',
        time: stampOf(item.date, item.startTime) + CONFIG.noShowReleaseAfter * 60 * 1000,
        venueName: item.venueName || '',
        date: item.date || '',
        range: (item.startTime || '') + '-' + (item.endTime || '')
      });
    } else if (item.status === 'cancelled' && item.lateCancel) {
      const cancelTime = stampOfValue(item.cancelTime);
      lateCancel.push({
        id: item._id || '',
        time: cancelTime || stampOf(item.date, item.startTime),
        venueName: item.venueName || '',
        date: item.date || '',
        range: (item.startTime || '') + '-' + (item.endTime || '')
      });
    }
  });
  noShow.sort((a, b) => a.time - b.time);
  lateCancel.sort((a, b) => a.time - b.time);
  return { noShow, lateCancel };
}

// 每满 count 次生成一条处罚，触发时间为该组最后一次违约的时间
function buildPenalties(events, type, typeLabel, reason, count, days, now) {
  const penalties = [];
  const groups = Math.floor(events.length / count);
  for (let i = 0; i < groups; i++) {
    const slice = events.slice(i * count, (i + 1) * count);
    const triggerTime = slice[slice.length - 1].time;
    const untilTime = triggerTime + days * 24 * 60 * 60 * 1000;
    penalties.push({
      id: type + '-' + (i + 1),
      type: type,
      typeLabel: typeLabel,
      reason: reason,
      days: days,
      triggerTime: triggerTime,
      untilTime: untilTime,
      triggerText: formatTime(triggerTime),
      untilText: formatTime(untilTime),
      active: untilTime > now
    });
  }
  return penalties;
}

// records：本人预约记录；返回当前限制状态、未触发处罚的计数、生效处罚与全部历史处罚
function evaluate(records) {
  const now = Date.now();
  const events = collectViolations(records);
  const noShowPenalties = buildPenalties(
    events.noShow, 'noShow', '爽约限制',
    '累计 ' + CONFIG.noShowLimitCount + ' 次爽约',
    CONFIG.noShowLimitCount, CONFIG.noShowRestrictDays, now
  );
  const latePenalties = buildPenalties(
    events.lateCancel, 'lateCancel', '临近取消限制',
    '累计 ' + CONFIG.lateCancelLimitCount + ' 次临近取消',
    CONFIG.lateCancelLimitCount, CONFIG.lateCancelRestrictDays, now
  );
  const history = noShowPenalties.concat(latePenalties)
    .sort((a, b) => b.triggerTime - a.triggerTime);
  const activePenalties = history.filter(item => item.active);
  const untilStamp = activePenalties.reduce((max, item) => Math.max(max, item.untilTime), 0);
  const limited = untilStamp > now;

  const noShowProgress = events.noShow.length % CONFIG.noShowLimitCount;
  const lateCancelProgress = events.lateCancel.length % CONFIG.lateCancelLimitCount;

  return {
    noShowCount: events.noShow.length,
    lateCancelCount: events.lateCancel.length,
    noShowProgress: noShowProgress,
    lateCancelProgress: lateCancelProgress,
    limitCount: CONFIG.noShowLimitCount,
    lateLimitCount: CONFIG.lateCancelLimitCount,
    restrictDays: CONFIG.noShowRestrictDays,
    lateRestrictDays: CONFIG.lateCancelRestrictDays,
    limited: limited,
    untilText: limited ? formatTime(untilStamp) : '',
    activeReason: activePenalties.map(item => item.reason).join('、'),
    activePenalties: activePenalties,
    history: history
  };
}

module.exports = {
  evaluate,
  formatTime
};
