// utils/lifecycle.js
// 预约记录在“当前时间”下的有效状态：
// 超时未签到的 pending 视为 released（爽约），超过签退宽限的 using 视为 done。
// 各页面读取时统一按此推导，避免只在「我的预约」页写库导致状态不一致。
const { shouldAutoRelease, shouldAutoComplete } = require('./time.js');

function effectiveStatus(record) {
  if (!record) return '';
  if (record.status === 'pending' && shouldAutoRelease(record.date, record.startTime)) {
    return 'released';
  }
  if (record.status === 'using' && shouldAutoComplete(record.date, record.endTime)) {
    return 'done';
  }
  return record.status;
}

function isActive(record) {
  const status = effectiveStatus(record);
  return status === 'pending' || status === 'using';
}

// 返回按当前时间修正过状态的副本列表（不写库）
function normalize(records) {
  return (records || []).map(record => {
    const status = effectiveStatus(record);
    return status === record.status ? record : Object.assign({}, record, { status: status });
  });
}

module.exports = {
  effectiveStatus,
  isActive,
  normalize
};
