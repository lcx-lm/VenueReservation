// pages/verify/verify.js
// 校园身份认证：首次认证直接生效；已认证后再次进入为“申请修改”，需提交申请并由管理员审核
const { readProfile, writeProfile, isVerified } = require('../../utils/profile.js');
const CHANGE_KEY = 'profileChangeRequest';

function pad(n) {
  return n < 10 ? '0' + n : '' + n;
}

function nowText() {
  const d = new Date();
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
    ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

Page({
  data: {
    role: 'student',
    name: '',
    studentId: '',
    collegeIndex: -1,
    gradeIndex: -1,
    collegeOptions: ['计算机学院', '软件学院', '信息工程学院', '电子与通信学院', '机械工程学院', '经济管理学院', '外国语学院', '设计与艺术学院'],
    unitOptions: ['教务处', '学生工作处', '图书馆', '体育部', '后勤保障处', '其他单位'],
    orgOptions: ['计算机学院', '软件学院', '信息工程学院', '电子与通信学院', '机械工程学院', '经济管理学院', '外国语学院', '设计与艺术学院'],
    gradeOptions: ['2026', '2025', '2024', '2023', '2022'],
    fromMy: false,
    editMode: false,
    materials: []
  },

  onLoad(options) {
    const saved = readProfile();
    const verified = isVerified();
    let pending = null;
    try {
      pending = wx.getStorageSync(CHANGE_KEY) || null;
    } catch (err) {
      pending = null;
    }
    if (verified && pending) {
      wx.showToast({ title: '已有修改申请待审核', icon: 'none' });
      setTimeout(() => {
        if (getCurrentPages().length > 1) {
          wx.navigateBack();
        } else {
          wx.switchTab({ url: '/pages/index/index' });
        }
      }, 800);
      return;
    }
    const role = saved.role === 'teacher' ? 'teacher' : 'student';
    // 教职工选择所属单位，学生选择学院，两组选项不能混用
    const orgOptions = role === 'teacher' ? this.data.unitOptions : this.data.collegeOptions;
    this.setData({
      role: role,
      name: saved.name || '',
      studentId: saved.studentId || '',
      orgOptions: orgOptions,
      collegeIndex: orgOptions.indexOf(saved.college),
      gradeIndex: this.data.gradeOptions.indexOf(saved.grade),
      fromMy: options && options.from === 'my',
      editMode: verified
    });
    wx.setNavigationBarTitle({ title: verified ? '申请修改身份信息' : '校园身份认证' });
  },

  switchRole(e) {
    const role = e.currentTarget.dataset.role;
    if (!role || role === this.data.role) return;
    const orgOptions = role === 'teacher' ? this.data.unitOptions : this.data.collegeOptions;
    // 切换身份后已选学院/单位不再适用，重置选择
    this.setData({ role: role, orgOptions: orgOptions, collegeIndex: -1 });
  },

  onNameInput(e) {
    this.setData({ name: e.detail.value });
  },

  onStudentIdInput(e) {
    this.setData({ studentId: e.detail.value });
  },

  onCollegeChange(e) {
    this.setData({ collegeIndex: Number(e.detail.value) });
  },

  onGradeChange(e) {
    this.setData({ gradeIndex: Number(e.detail.value) });
  },

  // 上传证明材料（最多 3 张，保存在本机）
  chooseMaterials() {
    const remain = 3 - this.data.materials.length;
    if (remain <= 0) {
      wx.showToast({ title: '最多上传 3 张证明材料', icon: 'none' });
      return;
    }
    wx.chooseMedia({
      count: remain,
      mediaType: ['image'],
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: res => {
        const files = (res.tempFiles || []).map(item => item.tempFilePath).filter(Boolean);
        const savedPaths = files.map(path => {
          try {
            return wx.getFileSystemManager().saveFileSync(path);
          } catch (err) {
            console.error('保存证明材料失败：', err);
            return path;
          }
        });
        this.setData({ materials: this.data.materials.concat(savedPaths).slice(0, 3) });
      }
    });
  },

  removeMaterial(e) {
    const index = Number(e.currentTarget.dataset.index);
    const list = this.data.materials.slice();
    list.splice(index, 1);
    this.setData({ materials: list });
  },

  skipVerify() {
    if (getCurrentPages().length > 1) {
      wx.navigateBack();
    } else {
      wx.switchTab({ url: '/pages/index/index' });
    }
  },

  submit() {
    const { role, name, studentId, collegeIndex, gradeIndex, orgOptions, gradeOptions, fromMy, editMode } = this.data;
    const isTeacher = role === 'teacher';
    const idLabel = isTeacher ? '工号' : '学号';
    const orgLabel = isTeacher ? '所属单位' : '学院';
    const trimmedName = (name || '').trim();
    const trimmedId = (studentId || '').trim();
    if (!trimmedName) {
      wx.showToast({ title: '请输入姓名', icon: 'none' });
      return;
    }
    if (!/^\d{6,12}$/.test(trimmedId)) {
      wx.showToast({ title: idLabel + '应为 6-12 位数字', icon: 'none' });
      return;
    }
    if (collegeIndex < 0) {
      wx.showToast({ title: '请选择' + orgLabel, icon: 'none' });
      return;
    }
    if (!isTeacher && gradeIndex < 0) {
      wx.showToast({ title: '请选择入学年份', icon: 'none' });
      return;
    }

    const nextProfile = {
      role: role,
      name: trimmedName,
      studentId: trimmedId,
      college: orgOptions[collegeIndex],
      grade: isTeacher ? '' : gradeOptions[gradeIndex]
    };

    if (editMode) {
      // 已认证：提交修改申请，等待管理员审核后生效
      try {
        wx.setStorageSync(CHANGE_KEY, Object.assign({}, nextProfile, {
          materials: this.data.materials.slice(),
          submittedAt: nowText(),
          status: 'pending'
        }));
      } catch (err) {
        console.error('保存修改申请失败：', err);
        wx.showToast({ title: '提交失败，请重试', icon: 'none' });
        return;
      }
      wx.showToast({ title: '申请已提交，等待审核', icon: 'success' });
      setTimeout(() => {
        if (getCurrentPages().length > 1) {
          wx.navigateBack();
        } else {
          wx.switchTab({ url: '/pages/index/index' });
        }
      }, 800);
      return;
    }

    // 首次认证：直接生效
    const saved = readProfile();
    writeProfile(Object.assign({}, nextProfile, {
      nickname: saved.nickname || trimmedName
    }));

    wx.showToast({ title: '认证成功', icon: 'success' });
    setTimeout(() => {
      if (fromMy && getCurrentPages().length > 1) {
        wx.navigateBack();
      } else {
        wx.switchTab({ url: '/pages/index/index' });
      }
    }, 700);
  }
});
