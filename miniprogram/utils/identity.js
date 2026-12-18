// utils/identity.js
// 数据库为“所有用户可读，仅创建者可写”后，客户端查询不再自动限定本人。
// 前端无法直接取 openid（项目不使用云函数），因此：预约创建成功后回读该记录的
// _openid（记录由当前用户创建，服务端会自动写入）并缓存在本地，之后所有“我的”查询都按它过滤。
// 回读失败时把记录 ID 暂存在本地，下次进入“首页 / 我的预约”时继续重试。
const db = wx.cloud.database();
const STORAGE_KEY = 'myOpenid';
const PENDING_KEY = 'pendingLearnRecordId';

function getCachedOpenid() {
  try {
    return wx.getStorageSync(STORAGE_KEY) || '';
  } catch (err) {
    return '';
  }
}

function readPendingRecordId() {
  try {
    return wx.getStorageSync(PENDING_KEY) || '';
  } catch (err) {
    return '';
  }
}

function rememberRecordId(recordId) {
  if (!recordId) return;
  try {
    wx.setStorageSync(PENDING_KEY, recordId);
  } catch (err) {
    console.error('暂存待学习记录失败：', err);
  }
}

function clearPendingRecordId() {
  try {
    wx.removeStorageSync(PENDING_KEY);
  } catch (err) {
    console.error('清除待学习记录失败：', err);
  }
}

// 从一条本人创建的记录中学习 openid；不传 recordId 时自动使用本地暂存的记录 ID
function learnOpenid(recordId) {
  const cached = getCachedOpenid();
  if (cached) return Promise.resolve(cached);
  const targetId = recordId || readPendingRecordId();
  if (!targetId) return Promise.resolve('');
  return db.collection('reservation').doc(targetId).get()
    .then(res => {
      const openid = res.data && res.data._openid;
      if (openid) {
        try {
          wx.setStorageSync(STORAGE_KEY, openid);
        } catch (err) {
          console.error('缓存 openid 失败：', err);
        }
        clearPendingRecordId();
      }
      return openid || '';
    })
    .catch(() => '');
}

module.exports = {
  getCachedOpenid,
  learnOpenid,
  rememberRecordId
};
