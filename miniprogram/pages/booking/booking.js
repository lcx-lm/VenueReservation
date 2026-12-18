// pages/booking/booking.js
// 预约确认：用途与参与人数、容量/次数/重叠校验、预约成功凭证
const { getVenueById, generateSlots } = require('../../utils/venues.js');
const { friendlyDate, today } = require('../../utils/date.js');
const { parseHM, isSlotStarted } = require('../../utils/time.js');
const { getCachedOpenid, learnOpenid, rememberRecordId } = require('../../utils/identity.js');
const penalty = require('../../utils/penalty.js');
const capacity = require('../../utils/capacity.js');
const lifecycle = require('../../utils/lifecycle.js');
const quota = require('../../utils/quota.js');
const { fetchAll } = require('../../utils/db.js');
const { getDailyMaxCount, readProfile, isVerified } = require('../../utils/profile.js');
const CONFIG = require('../../utils/config.js');
const db = wx.cloud.database();
const dbCmd = db.command;

function buildRules() {
  return [
    '开始前 ' + CONFIG.checkInGraceBefore + ' 分钟可签到，开始后 ' + CONFIG.noShowReleaseAfter +
      ' 分钟未签到将自动释放并记 1 次爽约，释放后不返还当日预约次数。',
    '距开始不足 ' + CONFIG.latestCancelHours + ' 小时取消会记录 1 次临近取消，开始后不可取消；取消预约返还当日次数，同一使用日期最多取消 ' +
      CONFIG.dailyCancelMax + ' 次，用完后该日期之后预约的场次不可再取消。',
    '同一使用日期最多预约 ' + getDailyMaxCount() + ' 次（签到使用完成、超时未签到释放均计入次数，取消不计入），且本人同一时段仅可预约一场。',
    '累计 ' + CONFIG.noShowLimitCount + ' 次爽约将限制预约 ' + CONFIG.noShowRestrictDays + ' 天；累计 ' +
      CONFIG.lateCancelLimitCount + ' 次临近取消将限制预约 ' + CONFIG.lateCancelRestrictDays + ' 天，到期自动解除。',
    '共享场馆按参与人数累计占用名额，满员后不可再约；独占场馆同一时段仅可预约一场。',
    '图书馆自习室为座位制，每人限约 1 个座位，同伴请各自预约；其余场馆由预约人作为负责人填写参与人数，同伴无需单独预约。'
  ];
}

Page({
  data: {
    venue: null,
    date: '',
    dateText: '',
    rangeText: '',
    startTime: '',
    endTime: '',
    duration: 0,
    name: '',
    nameLocked: false,
    phone: '',
    purpose: '',
    participants: 1,
    seatMode: false,
    remaining: 0,
    maxParticipants: 0,
    remark: '',
    submitting: false,
    success: false,
    reservationId: '',
    showRuleConfirm: false,
    countdown: 0,
    canConfirm: false,
    checkInGraceBefore: CONFIG.checkInGraceBefore,
    ruleList: buildRules()
  },

  onLoad(options) {
    // 未完成校园身份认证不允许预约
    if (!isVerified()) {
      wx.showModal({
        title: '请先完成校园身份认证',
        content: '完成校园身份认证后才能预约场馆，认证信息仅保存在本机。',
        confirmText: '去认证',
        showCancel: false,
        success: () => wx.redirectTo({ url: '/pages/verify/verify' })
      });
      return;
    }
    const venue = getVenueById(options.venueId);
    if (!venue || !options.date || !options.startTime || !options.endTime) {
      this.abortInvalid('预约参数不完整，请返回重新选择');
      return;
    }
    // 不信任 URL 参数：按场馆固定时段重新校验起止时间，并重算时长与区间文案
    const date = options.date;
    const dateValid = /^\d{4}-\d{2}-\d{2}$/.test(date);
    const slots = generateSlots(venue);
    const startIdx = dateValid ? slots.findIndex(slot => slot.start === options.startTime) : -1;
    const endIdx = dateValid ? slots.findIndex(slot => slot.end === options.endTime) : -1;
    const duration = (startIdx >= 0 && endIdx >= startIdx)
      ? (endIdx - startIdx + 1) * CONFIG.slotHours
      : 0;
    if (startIdx < 0 || endIdx < startIdx || duration <= 0 || duration > venue.singleMaxHours) {
      this.abortInvalid('预约时段无效，请返回重新选择');
      return;
    }
    if (date < today()) {
      this.abortInvalid('预约日期已过期，请返回重新选择');
      return;
    }
    if (isSlotStarted(date, options.startTime)) {
      this.abortInvalid('该时段已经开始，请返回重新选择');
      return;
    }
    // 已实名认证的用户自动带入认证姓名且不可修改
    const saved = readProfile();
    this.setData({
      venue,
      date,
      dateText: friendlyDate(date),
      startTime: options.startTime,
      endTime: options.endTime,
      duration,
      rangeText: options.startTime + '-' + options.endTime,
      maxParticipants: venue.bookingMode === 'seat' ? 1 : venue.maxCapacity,
      seatMode: venue.bookingMode === 'seat',
      name: saved.name || '',
      nameLocked: true,
      ruleList: buildRules()
    });
    this.loadRemaining();
  },

  abortInvalid(message) {
    wx.showToast({ title: message, icon: 'none' });
    setTimeout(() => {
      if (getCurrentPages().length > 1) {
        wx.navigateBack();
      } else {
        wx.switchTab({ url: '/pages/index/index' });
      }
    }, 1200);
  },

  // 实时计算所选时段剩余名额，并同步人数上限
  loadRemaining() {
    const { venue, date, startTime, endTime } = this.data;
    if (!venue) return;
    fetchAll('reservation', { venueId: venue.id, date: date }, {
      orderBy: { field: 'createTime', order: 'asc' }
    })
      .then(records => {
        const remaining = capacity.minRemaining(startTime, endTime, records, venue);
        if (remaining <= 0) {
          this.setData({ remaining: 0, maxParticipants: 0 });
          wx.showModal({
            title: '名额已满',
            content: '所选时段名额已被约满，请返回重新选择其他时间。',
            showCancel: false,
            success: () => wx.navigateBack()
          });
          return;
        }
        const seatMode = venue.bookingMode === 'seat';
        const maxParticipants = seatMode ? 1 : Math.min(venue.maxCapacity, remaining);
        this.setData({
          remaining: remaining,
          maxParticipants: maxParticipants,
          participants: seatMode ? 1 : Math.min(this.data.participants, maxParticipants)
        });
      })
      .catch(err => {
        console.error('查询剩余名额失败：', err);
      });
  },

  onNameInput(e) {
    if (this.data.nameLocked) return;
    this.setData({ name: e.detail.value });
  },
  onPhoneInput(e) { this.setData({ phone: e.detail.value }); },
  onPurposeInput(e) { this.setData({ purpose: e.detail.value }); },
  onRemarkInput(e) { this.setData({ remark: e.detail.value }); },

  decreaseParticipants() {
    if (this.data.seatMode) return;
    this.setData({ participants: Math.max(1, this.data.participants - 1) });
  },

  increaseParticipants() {
    if (this.data.seatMode) {
      wx.showToast({ title: '自习室为座位制，每人限约 1 个座位', icon: 'none' });
      return;
    }
    const max = this.data.maxParticipants || (this.data.venue ? this.data.venue.maxCapacity : 1);
    if (this.data.participants >= max) {
      wx.showToast({ title: '所选时段最多可预约 ' + max + ' 人', icon: 'none' });
      return;
    }
    this.setData({ participants: Math.min(max, this.data.participants + 1) });
  },

  onUnload() {
    this.stopCountdown();
  },

  onSubmit() {
    const {
      venue, date, startTime, name, phone, purpose, submitting, showRuleConfirm
    } = this.data;
    if (!venue) return;
    if (!isVerified()) {
      wx.showModal({
        title: '请先完成校园身份认证',
        content: '完成校园身份认证后才能提交预约。',
        confirmText: '去认证',
        cancelText: '暂不',
        success: res => {
          if (res.confirm) wx.navigateTo({ url: '/pages/verify/verify' });
        }
      });
      return;
    }
    // 座位制场馆固定 1 人，其余场馆由负责人填写参与人数
    const participants = this.data.seatMode ? 1 : Number(this.data.participants);
    if (submitting || showRuleConfirm) return;
    if (!name.trim()) {
      wx.showToast({ title: '请输入预约人姓名', icon: 'none' });
      return;
    }
    if (!/^1[3-9]\d{9}$/.test(phone.trim())) {
      wx.showToast({ title: '请输入正确的手机号', icon: 'none' });
      return;
    }
    if (!purpose.trim()) {
      wx.showToast({ title: '请填写预约用途', icon: 'none' });
      return;
    }
    if (!Number.isInteger(participants) || participants < 1 || participants > venue.maxCapacity) {
      wx.showToast({ title: '参与人数应为 1-' + venue.maxCapacity + ' 人', icon: 'none' });
      return;
    }
    if (this.data.maxParticipants && participants > this.data.maxParticipants) {
      wx.showToast({ title: '所选时段仅剩 ' + this.data.maxParticipants + ' 个名额', icon: 'none' });
      return;
    }
    if (isSlotStarted(date, startTime)) {
      wx.showModal({ title: '时段不可预约', content: '该时段已经开始，请返回重新选择。', showCancel: false });
      return;
    }

    // 弹出规则确认层，倒计时结束才允许真正写入预约
    this.setData({
      showRuleConfirm: true,
      countdown: CONFIG.ruleConfirmSeconds,
      canConfirm: false
    });
    this.startCountdown();
  },

  startCountdown() {
    this.stopCountdown();
    this.countdownTimer = setInterval(() => {
      const next = this.data.countdown - 1;
      if (next <= 0) {
        this.stopCountdown();
        this.setData({ countdown: 0, canConfirm: true });
        return;
      }
      this.setData({ countdown: next });
    }, 1000);
  },

  stopCountdown() {
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
  },

  closeRuleConfirm() {
    this.stopCountdown();
    this.setData({ showRuleConfirm: false, canConfirm: false });
  },

  confirmRule() {
    if (!this.data.canConfirm) return;
    this.closeRuleConfirm();
    this.submitReservation();
  },

  submitReservation() {
    const { venue, date, startTime, endTime, duration, name, phone, purpose, participants, remark } = this.data;
    this.setData({ submitting: true });
    wx.showLoading({ title: '正在校验并提交' });

    // 限制期校验：未签到超时的 pending 按爽约计入，临近取消按 lateCancel 计入
    // 查询按 createTime 倒序，避免历史记录多时只看到最早的记录而漏算最近的违约
    const myOpenid = getCachedOpenid();
    const restrictQuery = myOpenid
      ? fetchAll('reservation', {
        _openid: myOpenid,
        status: dbCmd.in(['pending', 'released', 'cancelled'])
      }, { orderBy: { field: 'createTime', order: 'desc' } })
      : Promise.resolve([]);
    restrictQuery
      .then(records => {
        const state = penalty.evaluate(records);
        if (state.limited) {
          throw {
            code: 'RESTRICTED',
            message: '你因' + state.activeReason + '，已被限制预约至 ' + state.untilText + '，到期自动解除。'
          };
        }
        return myOpenid
          ? fetchAll('reservation', { date: date, _openid: myOpenid }, {
            orderBy: { field: 'createTime', order: 'desc' }
          })
          : Promise.resolve([]);
      })
      .then(records => {
        // 当日次数口径：除 cancelled 外全部计入（待使用/使用中/已完成/已释放，含隐藏记录）
        const usedCount = quota.dailyUsedCount(records, date);
        const dailyLimit = getDailyMaxCount();
        if (usedCount >= dailyLimit) {
          throw {
            code: 'DAILY_LIMIT',
            message: '每个使用日期最多预约 ' + dailyLimit + ' 次（取消返还次数，超时未签到释放与使用完成不返还），该日期已使用 ' +
              usedCount + ' 次预约额度。'
          };
        }
        // 同一用户同一时段仅可预约一场（跨场馆也不可重叠），仅比对仍有效的待使用/使用中记录
        const myActive = lifecycle.normalize(records).filter(
          record => record.status === 'pending' || record.status === 'using'
        );
        const myStart = parseHM(startTime);
        const myEnd = parseHM(endTime);
        const selfConflict = myActive.some(record =>
          record.startTime && record.endTime &&
          myStart < parseHM(record.endTime) && parseHM(record.startTime) < myEnd
        );
        if (selfConflict) {
          throw {
            code: 'SELF_CONFLICT',
            message: '你在该时段已有其他预约，请勿重复提交。'
          };
        }
        return fetchAll('reservation', { venueId: venue.id, date: date }, {
          orderBy: { field: 'createTime', order: 'asc' }
        });
      })
      .then(records => {
        const activeRecords = lifecycle.normalize(records).filter(
          record => record.status === 'pending' || record.status === 'using'
        );
        const remaining = capacity.minRemaining(startTime, endTime, activeRecords, venue);
        if (participants > remaining) {
          throw {
            code: 'CAPACITY',
            message: remaining <= 0
              ? '所选时段名额已满，请返回重新选择时间。'
              : '所选时段名额不足，当前仅剩 ' + remaining + ' 位，请减少参与人数或更换时段。'
          };
        }

        return db.collection('reservation').add({
          data: {
            venueId: venue.id,
            venueName: venue.name,
            venueImage: venue.image,
            location: venue.location,
            date: date,
            startTime: startTime,
            endTime: endTime,
            durationHours: duration,
            name: name.trim(),
            phone: phone.trim(),
            purpose: purpose.trim(),
            participants: participants,
            remark: remark.trim(),
            status: 'pending',
            checkInTime: '',
            checkOutTime: '',
            cancelReason: '',
            cancelTime: '',
            lateCancel: false,
            releaseTime: '',
            hidden: false,
            createTime: db.serverDate()
          }
        });
      })
      .then(addResult => {
        // 先记住记录 ID 并回读缓存 openid，再展示成功页，避免首单后“我的预约”仍为空
        rememberRecordId(addResult._id);
        return learnOpenid(addResult._id).then(() => addResult);
      })
      .then(addResult => {
        wx.hideLoading();
        this.setData({
          submitting: false,
          success: true,
          reservationId: addResult._id
        });
        // 缓存凭证数据，成功页可直接查看二维码
        try {
          wx.setStorageSync('voucherRecord', {
            _id: addResult._id,
            venueName: venue.name,
            venueImage: venue.image,
            location: venue.location,
            date: date,
            startTime: startTime,
            endTime: endTime,
            name: name.trim(),
            participants: participants,
            purpose: purpose.trim(),
            status: 'pending'
          });
        } catch (err) {
          console.error('写入凭证数据失败：', err);
        }
      })
      .catch(err => {
        wx.hideLoading();
        this.setData({ submitting: false });
        console.error('预约提交失败：', err);
        const knownCodes = ['DAILY_LIMIT', 'RESTRICTED', 'CAPACITY', 'SELF_CONFLICT'];
        const knownError = err && knownCodes.indexOf(err.code) >= 0;
        const titleMap = {
          DAILY_LIMIT: '预约次数已达上限',
          RESTRICTED: '预约受限',
          CAPACITY: '时段名额不足',
          SELF_CONFLICT: '时段重复预约'
        };
        const title = knownError ? titleMap[err.code] : '提交失败';
        const message = knownError ? err.message :
          ((err && (err.errMsg || err.message)) || JSON.stringify(err) || '未知错误');
        wx.showModal({ title: title, content: message, showCancel: false });
        // 名额发生变化时刷新剩余名额
        if (err && err.code === 'CAPACITY') {
          this.loadRemaining();
        }
      });
  },

  goVoucher() {
    wx.navigateTo({ url: '/pages/voucher/voucher' });
  },

  viewMyReservations() {
    wx.switchTab({ url: '/pages/my/my' });
  },

  continueBooking() {
    wx.navigateBack();
  }
});
