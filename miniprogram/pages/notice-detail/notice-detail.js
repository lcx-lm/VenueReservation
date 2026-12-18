// pages/notice-detail/notice-detail.js
// 通知详情：独立页面展示完整正文，进入即标记该条为已读
const NOTICES = require('../../utils/notices.js');
const noticeRead = require('../../utils/notice-read.js');

Page({
  data: {
    notice: null,
    paragraphs: [],
    notFound: false
  },

  onLoad(options) {
    const id = options && options.id;
    const target = NOTICES.find(item => item.id === id);
    if (!target) {
      this.setData({ notFound: true });
      return;
    }
    noticeRead.markRead(target.id);
    this.setData({
      notice: {
        type: target.type,
        typeLabel: target.typeLabel,
        title: target.title,
        time: target.time
      },
      paragraphs: (target.content || '').split('\n').filter(p => p.trim())
    });
    wx.setNavigationBarTitle({ title: target.typeLabel });
  },

  goBack() {
    wx.navigateBack();
  }
});
