// utils/date.js
// 日期工具函数
const WEEK_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function pad(n) {
  return n < 10 ? '0' + n : '' + n;
}

function formatDate(d) {
  const date = d instanceof Date ? d : new Date(d);
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

function today() {
  return formatDate(new Date());
}

function isToday(dateStr) {
  return dateStr === today();
}

function friendlyDate(dateStr) {
  if (dateStr === today()) return '今天';
  const tomorrow = formatDate(new Date(Date.now() + 86400000));
  if (dateStr === tomorrow) return '明天';
  return dateStr;
}

// 首页 Hero 使用的中文日期
function getTodayLabel() {
  const d = new Date();
  return (d.getMonth() + 1) + '月' + d.getDate() + '日 · ' + WEEK_NAMES[d.getDay()];
}

// 生成从今日起连续几天的日期条数据
function getUpcomingDays(count) {
  const total = count || 7;
  const result = [];
  for (let i = 0; i < total; i++) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + i);
    result.push({
      date: formatDate(d),
      day: pad(d.getDate()),
      month: (d.getMonth() + 1) + '月',
      week: i === 0 ? '今天' : (i === 1 ? '明天' : WEEK_NAMES[d.getDay()])
    });
  }
  return result;
}

module.exports = {
  formatDate,
  today,
  isToday,
  friendlyDate,
  getTodayLabel,
  getUpcomingDays
};
