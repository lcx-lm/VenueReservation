// pages/voucher/voucher.js
// 预约凭证：二维码由预约单号生成，可加入手机日历提醒
const { createMatrix } = require('../../utils/qrcode.js');
const CONFIG = require('../../utils/config.js');

// 把数据库时间（Date / ISO 字符串 / 时间戳）格式化为 HH:mm
function formatClock(value) {
  if (!value) return '';
  let date = null;
  if (value instanceof Date) {
    date = value;
  } else if (typeof value === 'object' && value.$date) {
    date = new Date(value.$date);
  } else if (typeof value === 'number') {
    date = new Date(value);
  } else {
    date = new Date(String(value).replace(/-/g, '/').replace('T', ' ').replace(/\.\d+Z?$/, ''));
  }
  if (!date || isNaN(date.getTime())) return '';
  const pad = n => (n < 10 ? '0' + n : '' + n);
  return pad(date.getHours()) + ':' + pad(date.getMinutes());
}

Page({
  data: {
    record: null,
    code: '',
    checkInText: '',
    checkOutText: '',
    checkInGraceBefore: CONFIG.checkInGraceBefore,
    noShowReleaseAfter: CONFIG.noShowReleaseAfter,
    drawn: false,
    qrFailed: false
  },

  onLoad() {
    let record = null;
    try {
      record = wx.getStorageSync('voucherRecord') || null;
    } catch (err) {
      record = null;
    }
    if (!record || !record._id) {
      wx.showToast({ title: '凭证信息缺失', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 900);
      return;
    }
    // canvas 位于 wx:if="{{record}}" 内，必须等 setData 渲染完成后再查询节点
    this.setData({
      record: record,
      code: record._id.slice(-10).toUpperCase(),
      checkInText: formatClock(record.checkInTime),
      checkOutText: formatClock(record.checkOutTime),
      qrFailed: false
    }, () => {
      wx.nextTick(() => this.drawQr(this.buildQrText(record)));
    });
  },

  buildQrText(record) {
    return 'CAMPUS|' + record._id + '|' + record.date + '|' + record.startTime + '-' + record.endTime;
  },

  retryQr() {
    const record = this.data.record;
    if (!record) return;
    this.setData({ qrFailed: false });
    wx.nextTick(() => this.drawQr(this.buildQrText(record)));
  },

  // 节点未就绪时自动重试（最多 3 次），仍失败则展示可点击重试的提示
  drawQr(text, attempt) {
    const tryCount = attempt || 0;
    wx.createSelectorQuery().in(this)
      .select('#qrCanvas')
      .fields({ node: true, size: true })
      .exec(res => {
        const item = res && res[0];
        if (!item || !item.node) {
          if (tryCount < 3) {
            setTimeout(() => this.drawQr(text, tryCount + 1), 120);
            return;
          }
          console.error('二维码画布未就绪');
          this.setData({ qrFailed: true });
          return;
        }
        const canvas = item.node;
        const ctx = canvas.getContext('2d');
        this.qrCanvas = canvas;
        // 新版基础库用 getWindowInfo，旧版本回退到 getSystemInfoSync
        const winInfo = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
        const dpr = (winInfo && winInfo.pixelRatio) || 2;
        canvas.width = item.width * dpr;
        canvas.height = item.height * dpr;
        ctx.scale(dpr, dpr);

        let qr = null;
        try {
          qr = createMatrix(text, 'M');
        } catch (err) {
          console.error('二维码生成失败：', err);
          this.setData({ qrFailed: true });
          return;
        }

        const padding = 6;
        const cell = (item.width - padding * 2) / qr.size;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, item.width, item.height);
        ctx.fillStyle = '#123b36';
        for (let row = 0; row < qr.size; row++) {
          for (let col = 0; col < qr.size; col++) {
            if (qr.matrix[row][col]) {
              ctx.fillRect(padding + col * cell, padding + row * cell, Math.ceil(cell), Math.ceil(cell));
            }
          }
        }
        this.setData({ drawn: true, qrFailed: false });
      });
  },

  copyCode() {
    wx.setClipboardData({
      data: this.data.code,
      success: () => wx.showToast({ title: '凭证号已复制', icon: 'success' })
    });
  },

  // 把二维码导出成图片保存到相册
  saveQr() {
    const canvas = this.qrCanvas;
    if (!canvas) {
      wx.showToast({ title: '二维码还未生成', icon: 'none' });
      return;
    }
    wx.canvasToTempFilePath({
      canvas: canvas,
      success: res => {
        wx.saveImageToPhotosAlbum({
          filePath: res.tempFilePath,
          success: () => wx.showToast({ title: '凭证已保存到相册', icon: 'success' }),
          fail: err => {
            const msg = (err && err.errMsg) || '';
            if (/auth|deny|denied/i.test(msg)) {
              wx.showModal({
                title: '需要相册权限',
                content: '保存凭证需要访问相册，请在设置中允许后重试。',
                confirmText: '去设置',
                success: r => {
                  if (r.confirm) wx.openSetting();
                }
              });
            } else {
              wx.showToast({ title: '保存失败，请重试', icon: 'none' });
            }
          }
        });
      },
      fail: err => {
        console.error('导出二维码失败：', err);
        wx.showToast({ title: '保存失败，请重试', icon: 'none' });
      }
    });
  },

  addToCalendar() {
    const record = this.data.record;
    if (!record) return;
    if (typeof wx.addPhoneCalendar !== 'function') {
      wx.showToast({ title: '当前微信版本不支持加入日历，请手动设置提醒', icon: 'none' });
      return;
    }
    const start = new Date(record.date + 'T' + record.startTime + ':00').getTime();
    const end = new Date(record.date + 'T' + record.endTime + ':00').getTime();
    wx.addPhoneCalendar({
      title: record.venueName + ' 预约',
      startTime: Math.floor(start / 1000),
      endTime: Math.floor(end / 1000),
      alarm: true,
      alarmOffset: CONFIG.checkInGraceBefore * 60,
      description: '凭证号 ' + this.data.code + '，请提前 ' + CONFIG.checkInGraceBefore + ' 分钟到场签到',
      success: () => wx.showToast({ title: '已加入日历', icon: 'success' }),
      fail: err => wx.showToast({ title: (err && err.errMsg) || '加入日历失败', icon: 'none' })
    });
  }
});
