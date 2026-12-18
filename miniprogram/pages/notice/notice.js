// pages/notice/notice.js
// 通知中心：全部用户可见，阅读与删除状态保存在本机，点击进入独立详情页
const NOTICES = require('../../utils/notices.js');
const noticeRead = require('../../utils/notice-read.js');

function buildSummary(content) {
  const first = (content || '').split('\n')[0] || '';
  return first.length > 42 ? first.slice(0, 42) + '…' : first;
}

Page({
  data: {
    list: [],
    unreadCount: 0,
    manageMode: false,
    deletedCount: 0
  },

  onShow() {
    this.render();
  },

  render() {
    const readList = noticeRead.readIds();
    const deleted = noticeRead.readDeletedIds();
    const visible = NOTICES.filter(item => deleted.indexOf(item.id) === -1);
    const list = visible.map(item => ({
      id: item.id,
      type: item.type,
      typeLabel: item.typeLabel,
      title: item.title,
      time: item.time,
      summary: buildSummary(item.content),
      read: readList.indexOf(item.id) >= 0
    }));
    this.setData({
      list: list,
      unreadCount: list.filter(item => !item.read).length,
      deletedCount: deleted.filter(id => NOTICES.some(item => item.id === id)).length
    });
  },

  openDetail(e) {
    if (this.data.manageMode) return;
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: '/pages/notice-detail/notice-detail?id=' + id });
  },

  markAllRead() {
    if (!this.data.unreadCount) return;
    noticeRead.markAllRead(this.data.list.map(item => item.id));
    this.render();
    wx.showToast({ title: '已全部标为已读', icon: 'success' });
  },

  // 通知管理：进入管理模式后可逐条删除通知
  toggleManage() {
    this.setData({ manageMode: !this.data.manageMode });
  },

  deleteItem(e) {
    const id = e.currentTarget.dataset.id;
    const target = this.data.list.find(item => item.id === id);
    if (!target) return;
    wx.showModal({
      title: '删除通知',
      content: '确定删除「' + target.title + '」吗？删除后将从通知中心移除。',
      confirmText: '删除',
      confirmColor: '#e2513e',
      success: res => {
        if (!res.confirm) return;
        noticeRead.removeNotice(id);
        this.render();
        wx.showToast({ title: '已删除', icon: 'success' });
      }
    });
  },

  restoreNotices() {
    noticeRead.restoreNotices();
    this.render();
    wx.showToast({ title: '已恢复默认通知', icon: 'success' });
  }
});
