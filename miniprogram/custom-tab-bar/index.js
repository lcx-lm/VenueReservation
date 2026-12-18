// custom-tab-bar/index.js
// 自定义底部导航：中间凸起「快速预约」按钮，直接选场馆进入时段选择
const { venues } = require('../utils/venues.js');

Component({
  data: {
    selected: 0,
    list: [
      {
        pagePath: '/pages/index/index',
        text: '空间预约',
        icon: '/images/icons/home.png',
        activeIcon: '/images/icons/home-active.png'
      },
      {
        pagePath: '/pages/my/my',
        text: '我的预约',
        icon: '/images/icons/usercenter.png',
        activeIcon: '/images/icons/usercenter-active.png'
      }
    ]
  },

  methods: {
    switchTab(e) {
      const index = Number(e.currentTarget.dataset.index);
      const item = this.data.list[index];
      if (!item) return;
      wx.switchTab({ url: item.pagePath });
      this.setData({ selected: index });
    },

    quickBook() {
      wx.showActionSheet({
        alertText: '选择要预约的空间',
        itemList: venues.map(venue => venue.name),
        success: res => {
          const venue = venues[res.tapIndex];
          if (!venue) return;
          wx.navigateTo({ url: '/pages/detail/detail?id=' + venue.id });
        }
      });
    }
  }
});
