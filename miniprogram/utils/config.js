// utils/config.js
// 系统预约参数（对应报告中的 system_config 配置项，前端常量模拟）
const CONFIG = {
  dailyMaxCount: 3,          // 学生每个使用日期最大预约次数（爽约释放、使用完成均占用，取消返还）
  teacherDailyMaxCount: 5,   // 教职工每个使用日期最大预约次数（同上）
  dailyCancelMax: 2,         // 同一使用日期最多取消次数（提前与临近取消合并计算，取消后返还预约次数）
  slotHours: 1,              // 时段粒度（小时），用于连续选择与时长计算
  latestCancelHours: 2,      // 距离开始不足该小时数取消，记为一次临近取消
  checkInGraceBefore: 15,    // 签到窗口：开始前多少分钟可签到
  checkOutGraceAfter: 30,    // 签退窗口：结束后多少分钟内可签退
  noShowReleaseAfter: 15,    // 开始后多少分钟未签到，自动释放预约
  ruleConfirmSeconds: 15,    // 提交前阅读预约规则的强制等待秒数
  noShowLimitCount: 3,       // 累计爽约达到该次数进入限制期
  noShowRestrictDays: 3,     // 爽约限制预约的天数
  lateCancelLimitCount: 3,   // 累计临近取消达到该次数进入限制期
  lateCancelRestrictDays: 1  // 临近取消限制预约的天数
};

module.exports = CONFIG;
