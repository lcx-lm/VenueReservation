// utils/notice-read.js
// 通知已读状态与本地删除记录：列表页、详情页与首页铃铛共用
const READ_KEY = 'noticeReadIds';
const DELETE_KEY = 'noticeDeletedIds';

function readIds() {
  try {
    return wx.getStorageSync(READ_KEY) || [];
  } catch (err) {
    return [];
  }
}

function saveIds(ids) {
  try {
    wx.setStorageSync(READ_KEY, ids);
  } catch (err) {
    console.error('保存通知已读状态失败：', err);
  }
}

function markRead(id) {
  if (!id) return readIds();
  const ids = readIds();
  if (ids.indexOf(id) === -1) {
    ids.push(id);
    saveIds(ids);
  }
  return ids;
}

function markAllRead(noticeIds) {
  const merged = readIds().slice();
  (noticeIds || []).forEach(id => {
    if (merged.indexOf(id) === -1) merged.push(id);
  });
  saveIds(merged);
  return merged;
}

// 本机删除的通知 id：静态数据无法真正删除，删除后仅在本机隐藏
function readDeletedIds() {
  try {
    return wx.getStorageSync(DELETE_KEY) || [];
  } catch (err) {
    return [];
  }
}

function removeNotice(id) {
  if (!id) return readDeletedIds();
  const ids = readDeletedIds();
  if (ids.indexOf(id) === -1) {
    ids.push(id);
    try {
      wx.setStorageSync(DELETE_KEY, ids);
    } catch (err) {
      console.error('保存通知删除状态失败：', err);
    }
  }
  return ids;
}

function restoreNotices() {
  try {
    wx.setStorageSync(DELETE_KEY, []);
  } catch (err) {
    console.error('恢复通知失败：', err);
  }
}

module.exports = {
  readIds,
  markRead,
  markAllRead,
  readDeletedIds,
  removeNotice,
  restoreNotices
};
