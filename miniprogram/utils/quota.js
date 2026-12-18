// utils/quota.js
// 每日预约次数与取消次数口径（所有页面共用，避免各页算法不一致）：
// - 预约提交成功即占用当日 1 次额度；
// - 取消（提前或临近）返还 1 次额度；同一使用日期最多取消 dailyCancelMax 次；
// - 超时未签到释放（爽约）、签到使用完成均不返还次数；
// - 软删除（hidden: true）只影响列表展示，统计时仍传入原始全量记录。
const CONFIG = require('./config.js');
const lifecycle = require('./lifecycle.js');

// 某个使用日期已占用的预约次数：除 cancelled 外的所有记录（pending / using / done / released）
function dailyUsedCount(records, date) {
  return (records || []).filter(record =>
    record && record.date === date && lifecycle.effectiveStatus(record) !== 'cancelled'
  ).length;
}

// 某个使用日期已取消的次数（含临近取消、含已隐藏记录，防止删记录重置取消上限）
function dailyCancelCount(records, date) {
  return (records || []).filter(record =>
    record && record.date === date && record.status === 'cancelled'
  ).length;
}

function canCancelMore(records, date) {
  return dailyCancelCount(records, date) < CONFIG.dailyCancelMax;
}

module.exports = {
  dailyUsedCount,
  dailyCancelCount,
  canCancelMore
};
