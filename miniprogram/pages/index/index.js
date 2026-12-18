// pages/index/index.js
// 首页：今日预约 + 快捷入口 + 区域/类型/排序下拉筛选 + 场馆今日可选时段进度
const { venues, generateSlots } = require('../../utils/venues.js');
const { getTodayLabel, today } = require('../../utils/date.js');
const { nowMin, parseHM, isSlotStarted } = require('../../utils/time.js');
const CONFIG = require('../../utils/config.js');
const { getCachedOpenid, learnOpenid } = require('../../utils/identity.js');
const { isVerified, getDailyMaxCount, getRoleLabel } = require('../../utils/profile.js');
const capacity = require('../../utils/capacity.js');
const lifecycle = require('../../utils/lifecycle.js');
const { fetchAll } = require('../../utils/db.js');
const NOTICES = require('../../utils/notices.js');
const noticeRead = require('../../utils/notice-read.js');
const db = wx.cloud.database();

const CATEGORIES = [
  { key: 'all', label: '全部空间' },
  { key: 'lab', label: '实验科研' },
  { key: 'meeting', label: '会议研讨' },
  { key: 'sports', label: '运动健身' },
  { key: 'art', label: '艺术排练' },
  { key: 'study', label: '自习阅读' }
];

const SORTS = [
  { key: 'recommend', label: '推荐排序' },
  { key: 'capacity', label: '容量优先' },
  { key: 'duration', label: '开放时长' }
];

// 从场馆位置派生所属区域（真实数据，不造假）
function regionOf(location) {
  if (location.indexOf('实验') > -1) return '实验楼';
  if (location.indexOf('行政') > -1) return '行政楼';
  if (location.indexOf('体育') > -1) return '体育馆';
  if (location.indexOf('艺术') > -1) return '艺术楼';
  if (location.indexOf('图书') > -1) return '图书馆';
  if (location.indexOf('教学') > -1) return '教学楼';
  return '其他';
}

const regionSet = [];
venues.forEach(venue => {
  const r = regionOf(venue.location);
  if (regionSet.indexOf(r) === -1) regionSet.push(r);
});
const REGIONS = [{ key: 'all', label: '全部区域' }].concat(
  regionSet.map(r => ({ key: r, label: r }))
);

Page({
  data: {
    todayLabel: '',
    categories: CATEGORIES,
    regions: REGIONS,
    sorts: SORTS,
    activeCategory: 'all',
    activeRegion: 'all',
    activeSort: 'recommend',
    regionLabel: REGIONS[0].label,
    categoryLabel: CATEGORIES[0].label,
    sortLabel: SORTS[0].label,
    openPanel: '',
    allVenues: [],
    filteredVenues: [],
    featuredVenue: null,
    categoryCount: CATEGORIES.length - 1,
    todayBooking: null,
    hasToday: false,
    isDefaultView: true,
    unreadCount: 0,
    needVerify: false,
    occupancyError: false,
    checkInGraceBefore: CONFIG.checkInGraceBefore,
    noShowReleaseAfter: CONFIG.noShowReleaseAfter,
    latestCancelHours: CONFIG.latestCancelHours
  },

  onLoad() {
    this.setData({ todayLabel: getTodayLabel() });
  },

  onShow() {
    // 跨天切回前台时刷新日期文案，避免仍显示昨天
    this.setData({ todayLabel: getTodayLabel() });
    this.syncTabBar();
    this.refreshNotices();
    this.syncVerifyState();
    this.refreshVenues();
    this.loadVenueOccupancy();
    this.loadTodayBooking();
  },

  // 通知中心未读数：已读与已删除的 id 都存在本机
  refreshNotices() {
    const readList = noticeRead.readIds();
    const deletedList = noticeRead.readDeletedIds();
    const unreadCount = NOTICES.filter(
      item => deletedList.indexOf(item.id) === -1 && readList.indexOf(item.id) === -1
    ).length;
    this.setData({ unreadCount });
  },

  // 未认证时首次进入引导一次，之后可点页面顶部提示条再次认证
  syncVerifyState() {
    const verified = isVerified();
    this.setData({ needVerify: !verified });
    if (verified || this.verifyGuided) return;
    this.verifyGuided = true;
    let prompted = false;
    try {
      prompted = !!wx.getStorageSync('verifyPrompted');
    } catch (err) {
      prompted = false;
    }
    if (prompted) return;
    try {
      wx.setStorageSync('verifyPrompted', true);
    } catch (err) {
      console.error('记录认证引导状态失败：', err);
    }
    setTimeout(() => {
      wx.navigateTo({ url: '/pages/verify/verify' });
    }, 400);
  },

  goNotice() {
    this.setData({ openPanel: '' });
    wx.navigateTo({ url: '/pages/notice/notice' });
  },

  goVerify() {
    wx.navigateTo({ url: '/pages/verify/verify?from=my' });
  },

  // 自定义 tabBar 选中态同步
  syncTabBar() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 0 });
    }
  },

  // 刷新场馆开放状态、区域、今日可选时段进度
  // 今日可选时段需扣除已过时间与已满/被占用的时段（共享场馆按容量计算）
  refreshVenues() {
    const now = nowMin();
    const dateStr = today();
    const records = this.todayRecords || [];
    const allVenues = venues.map(venue => {
      const category = CATEGORIES.find(item => item.key === venue.category);
      const isOpen = now >= parseHM(venue.openStart) && now < parseHM(venue.openEnd);
      const slots = generateSlots(venue);
      const totalSlots = slots.length;
      // 已过的时段单独剔除，不把它们当成“已约满”计入进度条
      const futureSlots = slots.filter(slot => !isSlotStarted(dateStr, slot.start));
      const availableSlots = futureSlots.filter(
        slot => capacity.remainingFor(parseHM(slot.start), parseHM(slot.end), records, venue) > 0
      ).length;
      const occupied = futureSlots.length ? (futureSlots.length - availableSlots) / futureSlots.length : 0;
      return {
        ...venue,
        categoryLabel: category ? category.label : '校园空间',
        region: regionOf(venue.location),
        isOpen,
        openText: isOpen ? '开放中' : '已闭馆',
        totalSlots,
        futureSlots: futureSlots.length,
        availableSlots,
        availText: futureSlots.length
          ? '今日剩余可约 ' + availableSlots + '/' + futureSlots.length + ' 时段'
          : '今日时段已结束',
        availShortText: futureSlots.length
          ? '可选 ' + availableSlots + ' 个时段'
          : '今日时段已结束',
        progressPercent: futureSlots.length ? Math.round(occupied * 100) : 0
      };
    });
    const featuredVenue = allVenues.find(venue => venue.id === 'library') || allVenues[0];
    this.setData({ allVenues, featuredVenue });
    this.applyFilters();
  },

  // 查询今日全部有效预约，用于重算各场馆可选时段
  loadVenueOccupancy() {
    fetchAll('reservation', { date: today() }, {
      orderBy: { field: 'createTime', order: 'asc' }
    })
      .then(records => {
        this.todayRecords = lifecycle.normalize(records);
        this.setData({ occupancyError: false });
        this.refreshVenues();
      })
      .catch(err => {
        console.error('查询今日占用失败：', err);
        this.todayRecords = [];
        this.setData({ occupancyError: true });
        this.refreshVenues();
      });
  },

  retryOccupancy() {
    this.loadVenueOccupancy();
  },

  // 查询本人今日待使用/使用中预约，并把过期未签到、超时未签退的状态写回数据库
  loadTodayBooking() {
    if (!getCachedOpenid()) {
      // 首单创建后 openid 可能尚未缓存成功，尝试从暂存记录重试学习
      learnOpenid().then(openid => {
        if (openid) {
          this.loadTodayBooking();
        } else {
          this.setData({ todayBooking: null, hasToday: false });
        }
      });
      return;
    }
    const myOpenid = getCachedOpenid();
    const dateStr = today();
    fetchAll('reservation', { date: dateStr, _openid: myOpenid }, {
      orderBy: { field: 'startTime', order: 'asc' }
    })
      .then(raw => {
        const updates = [];
        raw.forEach(record => {
          const status = lifecycle.effectiveStatus(record);
          if (status === record.status) return;
          if (record.status === 'pending' && status === 'released') {
            updates.push(
              db.collection('reservation').doc(record._id).update({
                data: { status: 'released', releaseTime: db.serverDate() }
              })
            );
          } else if (record.status === 'using' && status === 'done') {
            updates.push(
              db.collection('reservation').doc(record._id).update({
                data: { status: 'done' }
              })
            );
          }
        });
        const active = lifecycle.normalize(raw).filter(
          record => record.status === 'pending' || record.status === 'using'
        );
        this.setData({ todayBooking: active[0] || null, hasToday: active.length > 0 });
        if (updates.length) Promise.all(updates).catch(() => {});
      })
      .catch(() => {
        this.setData({ todayBooking: null, hasToday: false });
      });
  },

  // 搜索改为独立页面：输入即出结果，避免结果藏在首页长列表下方
  goSearch() {
    this.setData({ openPanel: '' });
    wx.navigateTo({ url: '/pages/search/search' });
  },

  // 下拉筛选项展开 / 收起
  togglePanel(e) {
    const panel = e.currentTarget.dataset.panel;
    this.setData({ openPanel: this.data.openPanel === panel ? '' : panel });
  },

  closePanel() {
    this.setData({ openPanel: '' });
  },

  selectRegion(e) {
    const key = e.currentTarget.dataset.key;
    const target = REGIONS.find(item => item.key === key);
    this.setData({
      activeRegion: key,
      regionLabel: target ? target.label : REGIONS[0].label,
      openPanel: ''
    });
    this.applyFilters();
  },

  selectCategory(e) {
    const key = e.currentTarget.dataset.key;
    const target = CATEGORIES.find(item => item.key === key);
    this.setData({
      activeCategory: key,
      categoryLabel: target ? target.label : CATEGORIES[0].label,
      openPanel: ''
    });
    this.applyFilters();
  },

  selectSort(e) {
    const key = e.currentTarget.dataset.key;
    const target = SORTS.find(item => item.key === key);
    this.setData({
      activeSort: key,
      sortLabel: target ? target.label : SORTS[0].label,
      openPanel: ''
    });
    this.applyFilters();
  },

  resetFilters() {
    this.setData({
      activeCategory: 'all',
      activeRegion: 'all',
      activeSort: 'recommend',
      regionLabel: REGIONS[0].label,
      categoryLabel: CATEGORIES[0].label,
      sortLabel: SORTS[0].label,
      openPanel: ''
    });
    this.applyFilters();
  },

  // 区域 + 类型过滤，再按所选规则排序
  applyFilters() {
    const { activeCategory, activeRegion, activeSort } = this.data;
    const filteredVenues = this.data.allVenues.filter(venue => {
      const matchCategory = activeCategory === 'all' || venue.category === activeCategory;
      const matchRegion = activeRegion === 'all' || venue.region === activeRegion;
      return matchCategory && matchRegion;
    });

    if (activeSort === 'capacity') {
      filteredVenues.sort((a, b) => b.maxCapacity - a.maxCapacity);
    } else if (activeSort === 'duration') {
      filteredVenues.sort(
        (a, b) => (parseHM(b.openEnd) - parseHM(b.openStart)) - (parseHM(a.openEnd) - parseHM(a.openStart))
      );
    }

    this.setData({
      filteredVenues,
      isDefaultView: activeCategory === 'all' && activeRegion === 'all' && activeSort === 'recommend'
    });
  },

  goDetail(e) {
    wx.navigateTo({ url: '/pages/detail/detail?id=' + e.currentTarget.dataset.id });
  },

  goMy() {
    wx.switchTab({ url: '/pages/my/my' });
  },

  viewTodayBooking() {
    if (!this.data.hasToday) return;
    wx.switchTab({ url: '/pages/my/my' });
  },

  scrollToList() {
    this.setData({ openPanel: '' });
    wx.pageScrollTo({ selector: '#venueList', duration: 300 });
  },

  showRules() {
    wx.showModal({
      title: '预约与签到说明',
      content:
        '1. 当前身份：' + getRoleLabel() + '，每个使用日期最多预约 ' + getDailyMaxCount() + ' 次；取消返还次数（同一使用日期最多取消 ' +
          CONFIG.dailyCancelMax + ' 次），超时未签到释放与使用完成不返还，单次最长按场馆限制。\n' +
        '2. 开始前 ' + CONFIG.checkInGraceBefore + ' 分钟可签到，开始后 ' + CONFIG.noShowReleaseAfter + ' 分钟未签到将自动释放并记 1 次爽约。\n' +
        '3. 距开始不足 ' + CONFIG.latestCancelHours + ' 小时取消会记录 1 次临近取消；开始后不可取消。\n' +
        '4. 累计 ' + CONFIG.noShowLimitCount + ' 次爽约将限制预约 ' + CONFIG.noShowRestrictDays +
          ' 天；累计 ' + CONFIG.lateCancelLimitCount + ' 次临近取消将限制预约 ' +
          CONFIG.lateCancelRestrictDays + ' 天，到期自动解除。\n' +
        '5. 共享场馆按参与人数累计占用名额，满员后不可再约；独占场馆同一时段仅可预约一场。\n' +
        '6. 图书馆自习室为座位制，每人限约 1 个座位；其余场馆由负责人填写参与人数，同伴无需单独预约。',
      showCancel: false,
      confirmText: '我知道了'
    });
  }
});
