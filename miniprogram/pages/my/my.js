// pages/my/my.js
// 我的预约：状态总览、下一场安排、签到签退、取消与超时自动释放
const { friendlyDate } = require('../../utils/date.js');
const {
  shouldAutoRelease, shouldAutoComplete, canCheckIn, canCheckOut,
  minutesUntilStart
} = require('../../utils/time.js');
const CONFIG = require('../../utils/config.js');
const { getCachedOpenid, learnOpenid } = require('../../utils/identity.js');
const { readProfile, writeProfile, getRoleLabel, isVerified } = require('../../utils/profile.js');
const penalty = require('../../utils/penalty.js');
const lifecycle = require('../../utils/lifecycle.js');
const quota = require('../../utils/quota.js');
const { fetchAll } = require('../../utils/db.js');
const db = wx.cloud.database();
const CHANGE_KEY = 'profileChangeRequest';

function readChangeRequest() {
  try {
    return wx.getStorageSync(CHANGE_KEY) || null;
  } catch (err) {
    return null;
  }
}

function clearChangeRequest() {
  try {
    wx.setStorageSync(CHANGE_KEY, null);
  } catch (err) {
    console.error('清除修改申请失败：', err);
  }
}

const FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'pending', label: '待使用' },
  { key: 'using', label: '使用中' },
  { key: 'done', label: '已完成' },
  { key: 'cancelled', label: '已取消' },
  { key: 'released', label: '已释放' }
];

const STATUS_TEXT = {
  pending: '待使用',
  using: '使用中',
  done: '已完成',
  cancelled: '已取消',
  released: '已释放'
};

const EMPTY_TEXT = {
  all: '还没有预约记录，去挑选一个合适的空间吧',
  pending: '暂无待使用的预约',
  using: '暂无正在使用的空间',
  done: '暂无已完成的使用记录',
  cancelled: '暂无已取消的预约',
  released: '暂无超时释放的记录'
};

Page({
  data: {
    filters: FILTERS,
    activeFilter: 'all',
    allList: [],
    list: [],
    loading: true,
    loadFailed: false,
    latestCancelHours: CONFIG.latestCancelHours,
    checkInGraceBefore: CONFIG.checkInGraceBefore,
    checkOutGraceAfter: CONFIG.checkOutGraceAfter,
    dailyCancelMax: CONFIG.dailyCancelMax,
    pendingCount: 0,
    usingCount: 0,
    doneCount: 0,
    nextBooking: null,
    emptyText: EMPTY_TEXT.all,
    showCancelSheet: false,
    cancelTarget: null,
    cancelLate: false,
    cancelReasonInput: '',
    profile: {
      avatar: '',
      nickname: '同学',
      roleLabel: '学生',
      subText: '校园空间预约',
      campusLine1: '',
      campusLine2: '',
      verified: false,
      changePending: false
    },
    penalty: {
      limited: false,
      noShowCount: 0,
      lateCancelCount: 0,
      noShowProgress: 0,
      lateCancelProgress: 0,
      untilText: '',
      activeReason: '',
      limitCount: CONFIG.noShowLimitCount,
      restrictDays: CONFIG.noShowRestrictDays,
      lateLimitCount: CONFIG.lateCancelLimitCount,
      lateRestrictDays: CONFIG.lateCancelRestrictDays
    }
  },

  onShow() {
    this.syncTabBar();
    this.loadList();
    this.startTick();
  },

  onHide() {
    this.stopTick();
  },

  onUnload() {
    this.stopTick();
  },

  onPullDownRefresh() {
    this.loadList(() => wx.stopPullDownRefresh());
  },

  // 每 30 秒只重算时间敏感的按钮状态，不重新拉列表、不清空已有数据
  startTick() {
    this.stopTick();
    this.tickTimer = setInterval(() => {
      this.refreshTimeSensitive();
    }, 30000);
  },

  stopTick() {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  },

  refreshTimeSensitive() {
    const rawAll = this._allRecords || [];
    if (!rawAll.length) return;
    // 若有预约按时间应发生状态流转（超时释放/自动完成），重新同步一次列表
    const needReload = rawAll.some(
      record => lifecycle.effectiveStatus(record) !== record.status
    );
    if (needReload) {
      this.loadList();
      return;
    }
    // 重算按钮状态的同时重算违约/限制状态，限制期到期后横幅能自动消失
    this.setData(this.buildView(rawAll));
  },

  // 自定义 tabBar 选中态同步
  syncTabBar() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 });
    }
  },

  // 所有人可读的库表，按本地缓存的本人 openid 过滤；尚未预约过则直接空列表
  loadList(cb) {
    const myOpenid = getCachedOpenid();
    if (!myOpenid) {
      // 首单创建后 openid 可能尚未缓存成功，先从本地暂存的记录重试学习
      learnOpenid().then(openid => {
        if (openid) {
          this.loadList(cb);
          return;
        }
        this.renderList([]);
        if (cb) cb();
      });
      return;
    }
    this.setData({ loading: true, loadFailed: false });
    fetchAll('reservation', { _openid: myOpenid }, {
      orderBy: { field: 'createTime', order: 'desc' }
    })
      .then(raw => {
        const updates = [];
        raw.forEach(record => {
          if (record.status === 'pending' && shouldAutoRelease(record.date, record.startTime)) {
            updates.push(
              db.collection('reservation').doc(record._id).update({
                data: { status: 'released', releaseTime: db.serverDate() }
              })
            );
          } else if (record.status === 'using' && shouldAutoComplete(record.date, record.endTime)) {
            updates.push(
              db.collection('reservation').doc(record._id).update({
                data: { status: 'done' }
              })
            );
          }
        });
        if (!updates.length) {
          this.renderList(raw);
          if (cb) cb();
          return;
        }
        Promise.all(updates)
          .then(() => {
            if (cb) cb();
            this.loadList();
          })
          .catch(() => {
            this.renderList(raw);
            if (cb) cb();
          });
      })
      .catch(err => {
        console.error('加载预约失败：', err);
        this._allRecords = [];
        this.setData({
          loading: false,
          loadFailed: true,
          allList: [],
          list: [],
          pendingCount: 0,
          usingCount: 0,
          doneCount: 0,
          nextBooking: null,
          profile: this.buildProfile([]),
          emptyText: '加载失败，请下拉重新加载'
        });
        if (cb) cb();
      });
  },

  // 头像与昵称存本地：默认取最近一条预约的姓名，用户可自行更换
  buildProfile(list) {
    const saved = readProfile();
    const named = list.find(item => item.name);
    const nickname = saved.nickname || (named && named.name) || '同学';
    const line1 = [];
    if (saved.college) line1.push(saved.college);
    if (saved.grade) line1.push(saved.grade + ' 级');
    return {
      avatar: saved.avatar || '',
      nickname: nickname,
      roleLabel: getRoleLabel(),
      subText: '累计 ' + list.length + ' 次预约',
      campusLine1: line1.join('  '),
      campusLine2: saved.studentId ? (saved.role === 'teacher' ? '工号 ' : '学号 ') + saved.studentId : '',
      verified: isVerified(),
      changePending: !!readChangeRequest()
    };
  },

  // 已认证信息不可直接修改：提交修改申请后等待管理员审核
  openProfileCampus() {
    const request = readChangeRequest();
    if (request) {
      this.openChangeStatus(request);
      return;
    }
    if (!isVerified()) {
      this.goVerify();
      return;
    }
    wx.navigateTo({ url: '/pages/verify/verify?from=my&edit=1' });
  },

  openChangeStatus(request) {
    const roleLabel = request.role === 'teacher' ? '教职工' : '学生';
    const orgLine = request.college + (request.grade ? ' ' + request.grade + ' 级' : '');
    const materialText = (request.materials && request.materials.length)
      ? request.materials.length + ' 张'
      : '未上传';
    const content = '申请修改为：' + roleLabel + ' · ' + request.name + '\n' +
      orgLine + '\n' +
      (request.role === 'teacher' ? '工号 ' : '学号 ') + request.studentId + '\n' +
      '证明材料：' + materialText + '\n' +
      '提交时间：' + (request.submittedAt || '') + '\n' +
      '管理员审核通过后生效。';
    wx.showModal({
      title: '修改申请审核中',
      content: content,
      confirmText: '撤回申请',
      cancelText: '关闭',
      success: res => {
        if (res.confirm) this.withdrawChange();
      }
    });
  },

  withdrawChange() {
    clearChangeRequest();
    this.setData({ 'profile.changePending': false });
    wx.showToast({ title: '已撤回申请', icon: 'success' });
  },

  goPenalty() {
    wx.navigateTo({ url: '/pages/penalty/penalty' });
  },

  goVoucher(e) {
    const id = e.currentTarget.dataset.id;
    const record = (this.data.allList || []).find(item => item._id === id);
    if (!record) {
      wx.showToast({ title: '未找到预约信息', icon: 'none' });
      return;
    }
    try {
      wx.setStorageSync('voucherRecord', record);
    } catch (err) {
      console.error('写入凭证数据失败：', err);
    }
    wx.navigateTo({ url: '/pages/voucher/voucher' });
  },

  goVerify() {
    wx.navigateTo({ url: '/pages/verify/verify?from=my' });
  },

  onChooseAvatar(e) {
    const tempPath = e.detail && e.detail.avatarUrl;
    if (!tempPath) return;
    let finalPath = tempPath;
    try {
      finalPath = wx.getFileSystemManager().saveFileSync(tempPath);
    } catch (err) {
      console.error('头像本地保存失败：', err);
    }
    writeProfile({ avatar: finalPath });
    this.setData({ 'profile.avatar': finalPath });
    wx.showToast({ title: '头像已更新', icon: 'success' });
  },

  onNicknameBlur(e) {
    const value = (e.detail.value || '').trim();
    if (!value) return;
    writeProfile({ nickname: value });
    this.setData({ 'profile.nickname': value });
  },

  renderList(raw) {
    const all = lifecycle.normalize(raw || []);
    // 统计与展示共用“全量归一化记录”，隐藏记录只从列表中过滤，不再参与页面统计时丢掉
    this._allRecords = all;
    this.setData(this.buildView(all));
  },

  // 由状态已按当前时间归一化的全量记录（含 hidden 软删除项）生成页面数据
  buildView(all) {
    const activeFilter = this.data.activeFilter;
    const cancelledByDate = {};
    all.forEach(record => {
      if (record.status === 'cancelled') {
        cancelledByDate[record.date] = (cancelledByDate[record.date] || 0) + 1;
      }
    });
    const visible = all.filter(record => !record.hidden);
    const list = visible.map(record => {
      const start = record.startTime || '';
      const end = record.endTime || '';
      const remaining = minutesUntilStart(record.date, start);
      const cancelledCount = cancelledByDate[record.date] || 0;
      const cancelLimitReached = cancelledCount >= CONFIG.dailyCancelMax;
      const canCancel = record.status === 'pending' && remaining > 0 && !cancelLimitReached;
      return {
        ...record,
        statusText: STATUS_TEXT[record.status] || '未知状态',
        shortDate: (record.date || '').slice(5),
        dateText: record.date ? friendlyDate(record.date) : '',
        rangeText: start && end ? start + '-' + end : '',
        purposeText: record.purpose || '未填写用途',
        participantsText: (record.participants || 1) + ' 人',
        showRemark: !!record.remark,
        canCheckIn: record.status === 'pending' && canCheckIn(record.date, start, end),
        canCheckOut: record.status === 'using' && canCheckOut(record.date, end),
        canCancel: canCancel,
        cancelWarning: canCancel && remaining < CONFIG.latestCancelHours * 60,
        cancelLimitHint: record.status === 'pending' && remaining > 0 && cancelLimitReached
          ? '该使用日期已取消 ' + cancelledCount + '/' + CONFIG.dailyCancelMax + ' 次，不可再取消'
          : ''
      };
    });

    const pendingList = list
      .filter(item => item.status === 'pending')
      .sort((a, b) => ((a.date + a.startTime) < (b.date + b.startTime) ? -1 : 1));

    const filtered = activeFilter === 'all'
      ? list
      : list.filter(item => item.status === activeFilter);

    return {
      allList: list,
      list: filtered,
      loading: false,
      loadFailed: false,
      pendingCount: list.filter(item => item.status === 'pending').length,
      usingCount: list.filter(item => item.status === 'using').length,
      doneCount: list.filter(item => item.status === 'done').length,
      nextBooking: pendingList[0] || null,
      profile: this.buildProfile(list),
      // 违约与处罚按全量记录计算（含已隐藏的爽约/临近取消记录）
      penalty: penalty.evaluate(all),
      emptyText: EMPTY_TEXT[activeFilter] || EMPTY_TEXT.all
    };
  },

  switchFilter(e) {
    const key = e.currentTarget.dataset.key;
    const visible = key === 'all'
      ? this.data.allList
      : this.data.allList.filter(item => item.status === key);
    this.setData({
      activeFilter: key,
      list: visible,
      emptyText: EMPTY_TEXT[key] || EMPTY_TEXT.all
    });
  },

  signIn(e) {
    const id = e.currentTarget.dataset.id;
    const record = (this.data.allList || []).find(item => item._id === id);
    if (!record) return;
    if (!canCheckIn(record.date, record.startTime, record.endTime)) {
      wx.showToast({ title: '当前不在签到时间窗口内', icon: 'none' });
      this.loadList();
      return;
    }
    wx.showLoading({ title: '正在签到' });
    db.collection('reservation').doc(id).update({
      data: { status: 'using', checkInTime: db.serverDate() }
    }).then(() => {
      wx.hideLoading();
      wx.showToast({ title: '签到成功', icon: 'success' });
      this.loadList();
    }).catch(err => {
      wx.hideLoading();
      console.error('签到失败：', err);
      wx.showToast({ title: '签到失败，请重试', icon: 'none' });
    });
  },

  signOut(e) {
    const id = e.currentTarget.dataset.id;
    const record = (this.data.allList || []).find(item => item._id === id);
    if (!record) return;
    if (!canCheckOut(record.date, record.endTime)) {
      wx.showToast({ title: '当前不在签退时间窗口内', icon: 'none' });
      this.loadList();
      return;
    }
    wx.showLoading({ title: '正在签退' });
    db.collection('reservation').doc(id).update({
      data: { status: 'done', checkOutTime: db.serverDate() }
    }).then(() => {
      wx.hideLoading();
      wx.showToast({ title: '签退成功', icon: 'success' });
      this.loadList();
    }).catch(err => {
      wx.hideLoading();
      console.error('签退失败：', err);
      wx.showToast({ title: '签退失败，请重试', icon: 'none' });
    });
  },

  cancelBooking(e) {
    const id = e.currentTarget.dataset.id;
    const record = this.data.allList.find(item => item._id === id);
    if (!record) return;
    const remaining = minutesUntilStart(record.date, record.startTime);
    if (remaining <= 0) {
      wx.showToast({ title: '预约已开始，无法取消', icon: 'none' });
      return;
    }
    if (!quota.canCancelMore(this._allRecords || [], record.date)) {
      wx.showToast({ title: '该使用日期已取消 ' + CONFIG.dailyCancelMax + ' 次，无法再次取消', icon: 'none' });
      return;
    }
    this.setData({
      showCancelSheet: true,
      cancelTarget: record,
      cancelLate: remaining < CONFIG.latestCancelHours * 60,
      cancelReasonInput: ''
    });
  },

  onCancelReasonInput(e) {
    this.setData({ cancelReasonInput: e.detail.value });
  },

  closeCancelSheet() {
    this.setData({ showCancelSheet: false, cancelTarget: null });
  },

  confirmCancel() {
    const record = this.data.cancelTarget;
    if (!record) return;
    // 弹窗期间可能已到开始时间，确认前再次校验
    if (minutesUntilStart(record.date, record.startTime) <= 0) {
      this.setData({ showCancelSheet: false, cancelTarget: null });
      wx.showToast({ title: '预约已开始，无法取消', icon: 'none' });
      this.loadList();
      return;
    }
    // 弹窗期间取消次数可能已被用完，确认前再次校验
    if (!quota.canCancelMore(this._allRecords || [], record.date)) {
      this.setData({ showCancelSheet: false, cancelTarget: null });
      wx.showToast({ title: '该使用日期已取消 ' + CONFIG.dailyCancelMax + ' 次，无法再次取消', icon: 'none' });
      this.loadList();
      return;
    }
    // 以确认时刻重新判断是否属于临近取消
    const lateCancel = minutesUntilStart(record.date, record.startTime) < CONFIG.latestCancelHours * 60;
    const reason = (this.data.cancelReasonInput || '').trim();
    this.setData({ showCancelSheet: false });
    wx.showLoading({ title: '正在取消' });
    db.collection('reservation').doc(record._id).update({
      data: {
        status: 'cancelled',
        cancelReason: reason,
        cancelTime: db.serverDate(),
        lateCancel: lateCancel
      }
    }).then(() => {
      wx.hideLoading();
      this.setData({ cancelTarget: null });
      wx.showToast({ title: lateCancel ? '已取消并记录' : '预约已取消', icon: 'success' });
      this.loadList();
    }).catch(err => {
      wx.hideLoading();
      console.error('取消预约失败：', err);
      wx.showToast({ title: '取消失败，请重试', icon: 'none' });
    });
  },

  deleteBooking(e) {
    const id = e.currentTarget.dataset.id;
    const record = (this._allRecords || []).find(item => item._id === id);
    const isReleased = record && record.status === 'released';
    wx.showModal({
      title: '删除预约记录',
      // 软删除：仅隐藏显示，不返还次数、不清除爽约/取消次数统计
      content: isReleased
        ? '删除后记录不再显示，但仍计入爽约记录与当日预约次数，确定继续吗？'
        : '删除后记录不再显示，确定继续吗？',
      confirmColor: '#e56b4b',
      success: result => {
        if (!result.confirm) return;
        wx.showLoading({ title: '删除中' });
        db.collection('reservation').doc(id).update({
          data: { hidden: true }
        }).then(() => {
          wx.hideLoading();
          wx.showToast({ title: '记录已删除', icon: 'success' });
          this.loadList();
        }).catch(err => {
          wx.hideLoading();
          console.error('删除记录失败：', err);
          wx.showToast({ title: '删除失败，请重试', icon: 'none' });
        });
      }
    });
  },

  goDetail(e) {
    const id = e.currentTarget.dataset.id;
    const record = this.data.allList.find(item => item._id === id);
    const venueId = record ? record.venueId : '';
    if (!venueId) return;
    wx.navigateTo({ url: '/pages/detail/detail?id=' + venueId });
  },

  goIndex() {
    wx.switchTab({ url: '/pages/index/index' });
  }
});
