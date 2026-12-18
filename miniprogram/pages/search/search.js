// pages/search/search.js
// 独立搜索页：输入即出结果，顶部直接显示结果数量，避免结果藏在首页长列表下方
const { venues, generateSlots } = require('../../utils/venues.js');
const { today, getTodayLabel } = require('../../utils/date.js');
const { nowMin, parseHM, isSlotStarted } = require('../../utils/time.js');
const capacity = require('../../utils/capacity.js');
const lifecycle = require('../../utils/lifecycle.js');
const { fetchAll } = require('../../utils/db.js');

const CATEGORY_LABELS = {
  lab: '实验科研',
  meeting: '会议研讨',
  sports: '运动健身',
  art: '艺术排练',
  study: '自习阅读'
};

Page({
  data: {
    keyword: '',
    todayLabel: '',
    total: 0,
    results: [],
    loadError: false,
    hotKeywords: ['篮球', '会议室', '自习', '实验室', '投影']
  },

  onLoad() {
    this.setData({ todayLabel: getTodayLabel() });
    this.allVenues = this.buildVenues([]);
    this.applyKeyword('');
    // 再查今日预约，按占用/容量重算可选时段
    this.loadOccupancy();
  },

  // 失败时明确提示，不把查询失败伪装成“全部可约”
  loadOccupancy() {
    this.setData({ loadError: false });
    return fetchAll('reservation', { date: today() }, {
      orderBy: { field: 'createTime', order: 'asc' }
    })
      .then(records => {
        this.allVenues = this.buildVenues(lifecycle.normalize(records));
        this.applyKeyword(this.data.keyword);
      })
      .catch(err => {
        console.error('查询今日占用失败：', err);
        this.setData({ loadError: true });
      });
  },

  retryOccupancy() {
    this.loadOccupancy();
  },

  // 今日可选时段需扣除已过时间与已满/被占用的时段
  buildVenues(records) {
    const dateStr = today();
    const now = nowMin();
    return venues.map(venue => {
      const slots = generateSlots(venue);
      // 已过时段不计入分母与进度，避免闭馆后显示成“全部约满”
      const futureSlots = slots.filter(slot => !isSlotStarted(dateStr, slot.start));
      const availableSlots = futureSlots.filter(
        slot => capacity.remainingFor(parseHM(slot.start), parseHM(slot.end), records, venue) > 0
      ).length;
      const isOpen = now >= parseHM(venue.openStart) && now < parseHM(venue.openEnd);
      const categoryLabel = CATEGORY_LABELS[venue.category] || '校园空间';
      return {
        id: venue.id,
        name: venue.name,
        image: venue.image,
        location: venue.location,
        categoryLabel,
        isOpen,
        openText: isOpen ? '开放中' : '已闭馆',
        openRange: venue.openStart + '-' + venue.openEnd,
        maxCapacity: venue.maxCapacity,
        totalSlots: slots.length,
        futureSlots: futureSlots.length,
        availableSlots,
        availText: futureSlots.length
          ? '今日剩余可约 ' + availableSlots + '/' + futureSlots.length + ' 时段'
          : '今日时段已结束',
        text: (venue.name + venue.location + categoryLabel +
          (venue.facilities || []).join('') + (venue.tags || []).join('')).toLowerCase()
      };
    });
  },

  onInput(e) {
    this.applyKeyword(e.detail.value);
  },

  clearKeyword() {
    this.applyKeyword('');
  },

  tapHotKeyword(e) {
    const kw = e.currentTarget.dataset.kw;
    if (!kw) return;
    this.applyKeyword(kw);
  },

  applyKeyword(keyword) {
    const key = (keyword || '').trim().toLowerCase();
    const results = key
      ? (this.allVenues || []).filter(venue => venue.text.indexOf(key) > -1)
      : (this.allVenues || []);
    this.setData({ keyword, results, total: results.length });
  },

  goDetail(e) {
    wx.navigateTo({ url: '/pages/detail/detail?id=' + e.currentTarget.dataset.id });
  }
});
