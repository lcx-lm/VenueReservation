// pages/penalty/penalty.js
// 违约与处罚记录：展示当前限制状态、未触发处罚的违约计数、历史处罚记录
const { fetchAll } = require('../../utils/db.js');
const { getCachedOpenid } = require('../../utils/identity.js');
const penalty = require('../../utils/penalty.js');
const lifecycle = require('../../utils/lifecycle.js');
const CONFIG = require('../../utils/config.js');

Page({
  data: {
    loading: true,
    limited: false,
    untilText: '',
    activeReason: '',
    noShowProgress: 0,
    lateCancelProgress: 0,
    limitCount: CONFIG.noShowLimitCount,
    lateLimitCount: CONFIG.lateCancelLimitCount,
    restrictDays: CONFIG.noShowRestrictDays,
    lateRestrictDays: CONFIG.lateCancelRestrictDays,
    latestCancelHours: CONFIG.latestCancelHours,
    history: []
  },

  onShow() {
    this.load();
  },

  onPullDownRefresh() {
    this.load(() => wx.stopPullDownRefresh());
  },

  load(cb) {
    const myOpenid = getCachedOpenid();
    if (!myOpenid) {
      this.apply(penalty.evaluate([]));
      if (cb) cb();
      return;
    }
    this.setData({ loading: true });
    fetchAll('reservation', { _openid: myOpenid }, {
      orderBy: { field: 'createTime', order: 'desc' }
    })
      .then(records => {
        this.apply(penalty.evaluate(lifecycle.normalize(records)));
        if (cb) cb();
      })
      .catch(err => {
        console.error('加载违约记录失败：', err);
        this.setData({ loading: false });
        wx.showToast({ title: '加载失败，请下拉重试', icon: 'none' });
        if (cb) cb();
      });
  },

  apply(state) {
    const history = (state.history || []).map(item => Object.assign({}, item, {
      statusText: item.active ? '限制中' : '已解除'
    }));
    this.setData({
      loading: false,
      limited: state.limited,
      untilText: state.untilText,
      activeReason: state.activeReason,
      noShowProgress: state.noShowProgress,
      lateCancelProgress: state.lateCancelProgress,
      limitCount: state.limitCount,
      lateLimitCount: state.lateLimitCount,
      restrictDays: state.restrictDays,
      lateRestrictDays: state.lateRestrictDays,
      history: history
    });
  }
});
