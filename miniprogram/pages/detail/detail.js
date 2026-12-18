// pages/detail/detail.js
// 场馆详情：7 天日期条 + 连续时段选择 + 实时状态与规则校验
const { getVenueById, generateSlots } = require('../../utils/venues.js');
const { today, friendlyDate, getUpcomingDays } = require('../../utils/date.js');
const { parseHM, isSlotStarted } = require('../../utils/time.js');
const capacity = require('../../utils/capacity.js');
const { fetchAll } = require('../../utils/db.js');
const { isVerified, getDailyMaxCount } = require('../../utils/profile.js');
const CONFIG = require('../../utils/config.js');

const CATEGORY_NAMES = {
  lab: '实验科研',
  meeting: '会议研讨',
  sports: '运动健身',
  art: '艺术排练',
  study: '自习阅读'
};

Page({
  data: {
    venue: null,
    date: '',
    dateText: '',
    minDate: '',
    dateOptions: [],
    slots: [],
    selectedLabels: [],
    duration: 0,
    maxHours: 0,
    rangeText: '',
    loadError: false,
    latestCancelHours: CONFIG.latestCancelHours,
    checkInGraceBefore: CONFIG.checkInGraceBefore,
    noShowReleaseAfter: CONFIG.noShowReleaseAfter,
    dailyCancelMax: CONFIG.dailyCancelMax,
    dailyMaxCount: CONFIG.dailyMaxCount
  },

  onLoad(options) {
    const rawVenue = getVenueById(options.id);
    if (!rawVenue) {
      wx.showToast({ title: '场馆不存在', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 1200);
      return;
    }
    const venue = {
      ...rawVenue,
      categoryLabel: CATEGORY_NAMES[rawVenue.category] || '校园空间'
    };
    const currentDate = today();
    this._slotRequestId = 0;
    this._hasShown = false;
    wx.setNavigationBarTitle({ title: venue.name });
    this.setData({
      venue,
      date: currentDate,
      dateText: friendlyDate(currentDate),
      minDate: currentDate,
      dateOptions: getUpcomingDays(7),
      maxHours: venue.singleMaxHours
    });
    this.loadBookedSlots(currentDate);
  },

  onShow() {
    this.setData({ dailyMaxCount: getDailyMaxCount() });
    // 首次 onLoad 已加载；从确认页返回时刷新并清空选择
    if (!this._hasShown) {
      this._hasShown = true;
      return;
    }
    if (this.data.venue) {
      this.loadBookedSlots(this.data.date);
    }
  },

  /**
   * 数据库为“所有用户可读，仅创建者可写”，因此查到的是全部同学的有效预约。
   * 共享场馆按时段累计参与人数，满员才占用；独占场馆任一有效预约即占用。
   * 仅 pending/using 占用时段；过期、取消、释放记录不占用。
   */
  loadBookedSlots(date) {
    const venue = this.data.venue;
    if (!venue) return;
    const requestId = ++this._slotRequestId;
    const allSlots = generateSlots(venue);
    const shared = venue.shareMode === 'shared';
    this.setData({ loadError: false });
    wx.showLoading({ title: '更新时段' });

    fetchAll('reservation', { venueId: venue.id, date: date }, {
      orderBy: { field: 'createTime', order: 'asc' }
    })
      .then(records => {
        if (requestId !== this._slotRequestId) return;
        wx.hideLoading();

        const slots = allSlots.map(slot => {
          const start = parseHM(slot.start);
          const end = parseHM(slot.end);
          const past = isSlotStarted(date, slot.start);
          const remaining = capacity.remainingFor(start, end, records, venue);
          const booked = remaining <= 0;
          let statusText = '可约';
          if (past) {
            statusText = '已过';
          } else if (booked) {
            statusText = '已满';
          } else if (shared) {
            statusText = '余 ' + remaining + ' 位';
          }
          return {
            ...slot,
            past,
            remaining,
            booked,
            disabled: past || booked,
            selected: false,
            statusText
          };
        });
        this.setData({ slots, selectedLabels: [], duration: 0, rangeText: '' });
      })
      .catch(err => {
        if (requestId !== this._slotRequestId) return;
        wx.hideLoading();
        console.error('查询时段占用失败：', err);
        // 查询失败时不把所有时段伪装为可约，避免误提交
        this.setData({
          slots: [],
          selectedLabels: [],
          duration: 0,
          rangeText: '',
          loadError: true
        });
      });
  },

  selectDate(e) {
    this.changeDate(e.currentTarget.dataset.date);
  },

  onDateChange(e) {
    this.changeDate(e.detail.value);
  },

  changeDate(date) {
    if (!date || date === this.data.date) return;
    this.setData({ date, dateText: friendlyDate(date) });
    this.loadBookedSlots(date);
  },

  retrySlots() {
    this.loadBookedSlots(this.data.date);
  },

  // 首次点选、再次点选扩展连续区间；点击已选区间则清空
  selectSlot(e) {
    const label = e.currentTarget.dataset.label;
    const slots = this.data.slots;
    const index = slots.findIndex(slot => slot.label === label);
    if (index < 0) return;
    if (slots[index].past) {
      wx.showToast({ title: '该时段已开始，无法预约', icon: 'none' });
      return;
    }
    if (slots[index].booked) {
      wx.showToast({ title: '该时段已约满，请选择其他时间', icon: 'none' });
      return;
    }

    const selected = this.data.selectedLabels.slice();
    if (selected.length === 0) {
      this.applySelection([label]);
      return;
    }
    if (selected.indexOf(label) > -1) {
      this.applySelection([]);
      return;
    }

    const firstIndex = slots.findIndex(slot => slot.label === selected[0]);
    const low = Math.min(firstIndex, index);
    const high = Math.max(firstIndex, index);
    const candidate = [];
    let hasDisabled = false;
    for (let i = low; i <= high; i++) {
      candidate.push(slots[i].label);
      if (slots[i].disabled) hasDisabled = true;
    }
    if (hasDisabled) {
      wx.showToast({ title: '连续时段中不可包含已满或已过时间', icon: 'none' });
      return;
    }

    const duration = candidate.length * CONFIG.slotHours;
    if (duration > this.data.maxHours) {
      wx.showModal({
        title: '超出单次预约时长',
        content: '该场馆单次最长预约 ' + this.data.maxHours + ' 小时，当前选择为 ' + duration + ' 小时。已保留之前的选择。',
        showCancel: false
      });
      return;
    }
    this.applySelection(candidate);
  },

  applySelection(labels) {
    const slots = this.data.slots.map(slot => ({
      ...slot,
      selected: labels.indexOf(slot.label) > -1
    }));
    let rangeText = '';
    if (labels.length) {
      const first = slots.find(slot => slot.label === labels[0]);
      const last = slots.find(slot => slot.label === labels[labels.length - 1]);
      rangeText = first.start + '-' + last.end;
    }
    this.setData({
      slots,
      selectedLabels: labels,
      duration: labels.length * CONFIG.slotHours,
      rangeText
    });
  },

  goBooking() {
    const { venue, date, selectedLabels, duration, rangeText, slots } = this.data;
    if (!isVerified()) {
      wx.showModal({
        title: '请先完成校园身份认证',
        content: '完成校园身份认证后才能预约场馆，认证信息仅保存在本机。',
        confirmText: '去认证',
        cancelText: '暂不',
        success: res => {
          if (res.confirm) wx.navigateTo({ url: '/pages/verify/verify' });
        }
      });
      return;
    }
    if (!selectedLabels.length) {
      wx.showToast({ title: '请先选择连续预约时段', icon: 'none' });
      return;
    }
    const chosen = slots.filter(slot => selectedLabels.indexOf(slot.label) > -1);
    if (chosen.some(slot => slot.disabled)) {
      wx.showToast({ title: '所选时段状态已变化，请重新选择', icon: 'none' });
      this.loadBookedSlots(date);
      return;
    }
    if (duration > this.data.maxHours) {
      wx.showToast({ title: '预约时长超出限制', icon: 'none' });
      return;
    }
    wx.navigateTo({
      url: '/pages/booking/booking?venueId=' + venue.id +
        '&date=' + date +
        '&startTime=' + chosen[0].start +
        '&endTime=' + chosen[chosen.length - 1].end +
        '&duration=' + duration +
        '&range=' + encodeURIComponent(rangeText)
    });
  }
});
