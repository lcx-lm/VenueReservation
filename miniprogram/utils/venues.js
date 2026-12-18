// utils/venues.js
// 场馆静态数据（公共数据使用本地常量，预约数据存云数据库 reservation）
const CONFIG = require('./config.js');

function pad(n) {
  return n < 10 ? '0' + n : '' + n;
}
function fmtHM(min) {
  return pad(Math.floor(min / 60)) + ':' + pad(min % 60);
}

// 根据场馆开放时间生成固定粒度的可预约时段
function generateSlots(venue) {
  const [sh, sm] = venue.openStart.split(':').map(Number);
  const [eh, em] = venue.openEnd.split(':').map(Number);
  let cur = sh * 60 + sm;
  const end = eh * 60 + em;
  const step = CONFIG.slotHours * 60;
  const slots = [];
  while (cur + step <= end) {
    const s = cur;
    const e = cur + step;
    slots.push({
      start: fmtHM(s),
      end: fmtHM(e),
      label: fmtHM(s) + '-' + fmtHM(e)
    });
    cur = e;
  }
  return slots;
}

const venues = [
  {
    id: 'lab',
    name: '理化实验室',
    category: 'lab',
    shareMode: 'shared',
    image: '/images/venues/lab.jpg',
    location: '实验楼 A 区 301',
    capacity: '30 人',
    maxCapacity: 30,
    openStart: '08:00',
    openEnd: '21:00',
    singleMaxHours: 4,
    tags: ['实验', '科研', '器材齐全'],
    desc: '配备显微镜、离心机、电子天平等基础实验器材，支持物理、化学、生物类基础实验教学与学生课题研究。',
    facilities: ['显微镜', '实验台', '通风橱', '储物柜']
  },
  {
    id: 'meeting',
    name: '学术会议室',
    category: 'meeting',
    shareMode: 'exclusive',
    image: '/images/venues/meeting.jpg',
    location: '行政楼 2 层 201',
    capacity: '20 人',
    maxCapacity: 20,
    openStart: '08:00',
    openEnd: '21:00',
    singleMaxHours: 4,
    tags: ['会议', '投影', '研讨'],
    desc: '明亮通透的中型会议室，配备高清投影与视频会议设备，适合部门例会、学术报告与小组答辩。',
    facilities: ['投影仪', '白板', '视频会议', '饮水机']
  },
  {
    id: 'basketball',
    name: '室内篮球馆',
    category: 'sports',
    shareMode: 'shared',
    image: '/images/venues/basketball.jpg',
    location: '体育馆 1 层',
    capacity: '最多 24 人',
    maxCapacity: 24,
    openStart: '08:00',
    openEnd: '22:00',
    singleMaxHours: 3,
    tags: ['运动', '篮球', '室内'],
    desc: '标准室内篮球场，地板专业、灯光充足，可包场或约半场，适合班级比赛与日常训练。',
    facilities: ['标准场地', '记分牌', '更衣室', '观众席']
  },
  {
    id: 'dance',
    name: '舞蹈练功房',
    category: 'art',
    shareMode: 'exclusive',
    image: '/images/venues/dance.jpg',
    location: '艺术楼 2 层 205',
    capacity: '15 人',
    maxCapacity: 15,
    openStart: '08:00',
    openEnd: '21:00',
    singleMaxHours: 3,
    tags: ['舞蹈', '练功', '形体'],
    desc: '铺设专业地胶、整墙落地镜与把杆，音响设备齐全，适合舞蹈排练、形体训练与瑜伽课程。',
    facilities: ['落地镜', '把杆', '地胶', '音响']
  },
  {
    id: 'library',
    name: '图书馆自习室',
    category: 'study',
    shareMode: 'shared',
    bookingMode: 'seat',
    image: '/images/venues/library.jpg',
    location: '图书馆 2 层北区',
    capacity: '40 人',
    maxCapacity: 40,
    openStart: '08:00',
    openEnd: '22:00',
    singleMaxHours: 4,
    tags: ['自习', '安静', '阅览'],
    desc: '安静舒适的自习空间，插座充足、采光良好，紧邻书库与检索区，适合自习备考与阅读。',
    facilities: ['自习座位', '插座', '空调', '饮水机']
  },
  {
    id: 'seminar',
    name: '小组研讨间',
    category: 'meeting',
    shareMode: 'exclusive',
    image: '/images/venues/seminar.jpg',
    location: '教学楼 B 区 403',
    capacity: '8 人',
    maxCapacity: 8,
    openStart: '08:00',
    openEnd: '21:00',
    singleMaxHours: 2,
    tags: ['研讨', '小组', '投影'],
    desc: '封闭型小组讨论空间，配备大屏与书写白板，适合项目讨论、课题汇报与头脑风暴。',
    facilities: ['大屏', '白板', '讨论桌', 'WiFi']
  }
];

function getVenueById(id) {
  return venues.find(v => v.id === id) || null;
}

module.exports = {
  venues,
  getVenueById,
  generateSlots
};
