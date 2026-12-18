// utils/profile.js
// 本地校园身份资料：身份类型、头像、昵称、学院、入学年份、学号、姓名
// 项目不使用云函数，无法对接学校统一认证，身份信息保存在本机用于展示与记录核对
const CONFIG = require('./config.js');
const STORAGE_KEY = 'campusProfile';

function readProfile() {
  try {
    return wx.getStorageSync(STORAGE_KEY) || {};
  } catch (err) {
    return {};
  }
}

function writeProfile(patch) {
  const next = Object.assign(readProfile(), patch);
  try {
    wx.setStorageSync(STORAGE_KEY, next);
  } catch (err) {
    console.error('保存个人资料失败：', err);
  }
  return next;
}

// 身份类型：student（学生）/ teacher（教职工），默认按学生处理
function getRole() {
  return readProfile().role === 'teacher' ? 'teacher' : 'student';
}

function getRoleLabel() {
  return getRole() === 'teacher' ? '教职工' : '学生';
}

// 每日可预约次数随身份变化
function getDailyMaxCount() {
  return getRole() === 'teacher' ? CONFIG.teacherDailyMaxCount : CONFIG.dailyMaxCount;
}

// 是否已完成身份认证（姓名 + 学号/工号 + 学院/单位；学生另需入学年份）
function isVerified() {
  const p = readProfile();
  if (!p.name || !p.studentId || !p.college) return false;
  return p.role === 'teacher' ? true : !!p.grade;
}

module.exports = {
  readProfile,
  writeProfile,
  isVerified,
  getRole,
  getRoleLabel,
  getDailyMaxCount
};
