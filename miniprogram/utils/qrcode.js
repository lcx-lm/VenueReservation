// utils/qrcode.js
// 纯 JS 二维码生成（字节模式 / UTF-8，纠错等级 M，版本 1~15）
// 不依赖任何外部库或小程序/Node 专有 API

var MAX_VERSION = 15;

// 每个版本的总码字数（版本号作下标，0 位占位）
var TOTAL_CODEWORDS = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346, 404, 466, 532, 581, 655];

// 纠错等级 M 的分块表：[每块纠错码字数, 组1块数, 组1数据码字数, 组2块数, 组2数据码字数]
var EC_BLOCKS_M = [
  null,
  [10, 1, 16, 0, 0],
  [16, 1, 28, 0, 0],
  [26, 1, 44, 0, 0],
  [18, 2, 32, 0, 0],
  [24, 2, 43, 0, 0],
  [16, 4, 27, 0, 0],
  [18, 4, 31, 0, 0],
  [22, 2, 38, 2, 39],
  [22, 3, 36, 2, 37],
  [26, 4, 43, 1, 44],
  [30, 1, 50, 4, 51],
  [22, 6, 36, 2, 37],
  [22, 8, 37, 1, 38],
  [24, 4, 40, 5, 41],
  [24, 5, 41, 5, 42]
];

// 对齐图案中心坐标（版本号作下标，0 位占位）
var ALIGN_POSITIONS = [
  [], [],
  [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
  [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
  [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66],
  [6, 26, 48, 70]
];

// ---------- UTF-8 编码 ----------

function utf8Bytes(text) {
  var bytes = [];
  for (var i = 0; i < text.length; i++) {
    var code = text.charCodeAt(i);
    // 合并代理对
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      var next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i++;
      }
    }
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return bytes;
}

// ---------- GF(256) 有限域运算 ----------

var GF_EXP = new Array(512);
var GF_LOG = new Array(256);

(function initGaloisField() {
  var x = 1;
  for (var i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (var j = 255; j < 512; j++) GF_EXP[j] = GF_EXP[j - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

// 生成多项式，返回长度为 degree + 1 的系数数组（常量项在末尾）
function rsGeneratorPoly(degree) {
  var poly = [1];
  for (var i = 0; i < degree; i++) {
    var root = GF_EXP[i];
    var next = [];
    for (var k = 0; k <= poly.length; k++) next.push(0);
    for (var j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

// 计算 RS 纠错码字
function rsRemainder(data, eccLen) {
  var gen = rsGeneratorPoly(eccLen);
  var result = [];
  for (var i = 0; i < eccLen; i++) result.push(0);
  for (var d = 0; d < data.length; d++) {
    var factor = data[d] ^ result[0];
    result.shift();
    result.push(0);
    if (factor !== 0) {
      for (var j = 0; j < eccLen; j++) {
        result[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return result;
}

// 版本对应的数据码字总数
function dataCodewordCount(version) {
  var b = EC_BLOCKS_M[version];
  return b[1] * b[2] + b[3] * b[4];
}

// ---------- 数据编码 ----------

function pushBits(bits, value, len) {
  for (var i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1);
}

// 选择能容纳指定字节数的最小版本
function chooseVersion(byteLen) {
  for (var v = 1; v <= MAX_VERSION; v++) {
    var capacityBits = dataCodewordCount(v) * 8;
    var countBits = v <= 9 ? 8 : 16;
    if (4 + countBits + byteLen * 8 <= capacityBits) return v;
  }
  throw new Error('内容过长：超出二维码（版本 1~15，等级 M）容量上限');
}

// 生成带纠错码之前的完整数据码字（含模式、长度、终止符、填充）
function buildDataCodewords(bytes, version) {
  var totalData = dataCodewordCount(version);
  var capacityBits = totalData * 8;
  var bits = [];

  pushBits(bits, 0x4, 4); // 字节模式指示符 0100
  pushBits(bits, bytes.length, version <= 9 ? 8 : 16);
  for (var i = 0; i < bytes.length; i++) pushBits(bits, bytes[i], 8);

  // 终止符
  var termLen = Math.min(4, capacityBits - bits.length);
  pushBits(bits, 0, termLen);
  // 补齐字节边界
  while (bits.length % 8 !== 0) bits.push(0);

  var data = [];
  for (var p = 0; p < bits.length; p += 8) {
    var byteVal = 0;
    for (var q = 0; q < 8; q++) byteVal = (byteVal << 1) | bits[p + q];
    data.push(byteVal);
  }
  // 交替填充 0xEC / 0x11
  var padBytes = [0xec, 0x11];
  var k = 0;
  while (data.length < totalData) {
    data.push(padBytes[k % 2]);
    k++;
  }
  return data;
}

// 分块计算纠错码并按规则交织
function interleaveCodewords(data, version) {
  var info = EC_BLOCKS_M[version];
  var eccLen = info[0];
  var blocks = [];
  var offset = 0;

  function addBlocks(count, dataLen) {
    for (var i = 0; i < count; i++) {
      var chunk = data.slice(offset, offset + dataLen);
      offset += dataLen;
      blocks.push({ data: chunk, ecc: rsRemainder(chunk, eccLen) });
    }
  }
  addBlocks(info[1], info[2]);
  addBlocks(info[3], info[4]);

  var result = [];
  var maxData = Math.max(info[2], info[4]);
  for (var d = 0; d < maxData; d++) {
    for (var b = 0; b < blocks.length; b++) {
      if (d < blocks[b].data.length) result.push(blocks[b].data[d]);
    }
  }
  for (var e = 0; e < eccLen; e++) {
    for (var c = 0; c < blocks.length; c++) result.push(blocks[c].ecc[e]);
  }
  return result;
}

// ---------- 矩阵构建 ----------

function createMatrix2D(size, fill) {
  var m = [];
  for (var r = 0; r < size; r++) {
    var row = [];
    for (var c = 0; c < size; c++) row.push(fill);
    m.push(row);
  }
  return m;
}

// 判断定位图案区域内某点是否为深色（-1..7 的相对坐标，含分隔符）
function finderModuleValue(r, c) {
  if (r < 0 || c < 0 || r > 6 || c > 6) return false;
  var edge = r === 0 || r === 6 || c === 0 || c === 6;
  var core = r >= 2 && r <= 4 && c >= 2 && c <= 4;
  return edge || core;
}

function placeFinder(m, reserved, top, left, size) {
  for (var r = -1; r <= 7; r++) {
    for (var c = -1; c <= 7; c++) {
      var rr = top + r;
      var cc = left + c;
      if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
      m[rr][cc] = finderModuleValue(r, c);
      reserved[rr][cc] = true;
    }
  }
}

function placeAlignment(m, reserved, centerRow, centerCol, size) {
  for (var r = -2; r <= 2; r++) {
    for (var c = -2; c <= 2; c++) {
      var rr = centerRow + r;
      var cc = centerCol + c;
      if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
      var dark = Math.max(Math.abs(r), Math.abs(c)) !== 1;
      m[rr][cc] = dark;
      reserved[rr][cc] = true;
    }
  }
}

// 功能图案（定位/分隔/时序/对齐/深色模块/版本信息占位）
function placeFunctionPatterns(m, reserved, version, size) {
  // 定位图案
  placeFinder(m, reserved, 0, 0, size);
  placeFinder(m, reserved, 0, size - 7, size);
  placeFinder(m, reserved, size - 7, 0, size);
  var i;

  // 时序图案
  for (i = 8; i < size - 8; i++) {
    var dark = i % 2 === 0;
    m[6][i] = dark;
    reserved[6][i] = true;
    m[i][6] = dark;
    reserved[i][6] = true;
  }

  // 对齐图案（跳过与三个定位图案重叠的角落）
  var pos = ALIGN_POSITIONS[version];
  var last = pos.length - 1;
  for (var a = 0; a < pos.length; a++) {
    for (var b = 0; b < pos.length; b++) {
      if ((a === 0 && b === 0) || (a === 0 && b === last) || (a === last && b === 0)) continue;
      placeAlignment(m, reserved, pos[a], pos[b], size);
    }
  }

  // 预留格式信息区域
  for (i = 0; i <= 8; i++) {
    if (i !== 6) {
      reserved[8][i] = true;
      reserved[i][8] = true;
    }
  }
  reserved[8][8] = true;
  for (i = 0; i < 8; i++) {
    reserved[8][size - 1 - i] = true;
    reserved[size - 1 - i][8] = true;
  }

  // 预留版本信息区域（版本 7 及以上）
  if (version >= 7) {
    for (i = 0; i < 6; i++) {
      for (var j = 0; j < 3; j++) {
        reserved[i][size - 11 + j] = true;
        reserved[size - 11 + j][i] = true;
      }
    }
  }
}

// ---------- 格式信息 / 版本信息 ----------

// 15 位格式信息（纠错等级 M + 掩码号）
function formatInfoBits(mask) {
  var ecBits = 0; // 等级 M 的编码为 00
  var data = (ecBits << 3) | mask;
  var rem = data;
  for (var i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return (((data << 10) | rem) ^ 0x5412) & 0x7fff;
}

function placeFormatInfo(m, size, mask) {
  var bits = formatInfoBits(mask);
  var i;
  var bit = function (idx) {
    return ((bits >>> idx) & 1) === 1;
  };
  // 第一份：左上角定位图案周围
  for (i = 0; i <= 5; i++) m[i][8] = bit(i);
  m[7][8] = bit(6);
  m[8][8] = bit(7);
  m[8][7] = bit(8);
  for (i = 9; i < 15; i++) m[8][14 - i] = bit(i);
  // 第二份：右上 / 左下
  for (i = 0; i < 8; i++) m[8][size - 1 - i] = bit(i);
  for (i = 8; i < 15; i++) m[size - 15 + i][8] = bit(i);
  m[size - 8][8] = true; // 固定深色模块
}

// 18 位版本信息（版本 7 及以上）
function placeVersionInfo(m, size, version) {
  if (version < 7) return;
  var rem = version;
  for (var i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  var bits = (version << 12) | rem;
  for (var j = 0; j < 18; j++) {
    var dark = ((bits >>> j) & 1) === 1;
    var a = size - 11 + (j % 3);
    var b = Math.floor(j / 3);
    m[b][a] = dark;
    m[a][b] = dark;
  }
}

// ---------- 数据填充与掩码 ----------

// 按“之”字形从右下角开始填充数据位
function placeData(m, reserved, codewords, size) {
  var totalBits = codewords.length * 8;
  var bitIndex = 0;
  for (var right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // 跳过竖向时序图案
    var upward = ((right + 1) & 2) === 0;
    for (var vert = 0; vert < size; vert++) {
      for (var j = 0; j < 2; j++) {
        var col = right - j;
        var row = upward ? size - 1 - vert : vert;
        if (!reserved[row][col] && bitIndex < totalBits) {
          m[row][col] = ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) === 1;
          bitIndex++;
        }
      }
    }
  }
}

// 掩码条件（row 为行，col 为列）
function maskApplies(mask, row, col) {
  switch (mask) {
    case 0: return (row + col) % 2 === 0;
    case 1: return row % 2 === 0;
    case 2: return col % 3 === 0;
    case 3: return (row + col) % 3 === 0;
    case 4: return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5: return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6: return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7: return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
  }
  return false;
}

function applyMask(base, reserved, size, mask) {
  var out = [];
  for (var r = 0; r < size; r++) {
    var row = [];
    for (var c = 0; c < size; c++) {
      var v = base[r][c];
      if (!reserved[r][c] && maskApplies(mask, r, c)) v = !v;
      row.push(v);
    }
    out.push(row);
  }
  return out;
}

// ---------- 掩码惩罚评分 ----------

// 统计一条线上“类定位图案”出现次数（规则 3）
var FINDER_LIKE_A = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
var FINDER_LIKE_B = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];

function countFinderLike(line) {
  var count = 0;
  for (var i = 0; i + 11 <= line.length; i++) {
    var okA = true;
    var okB = true;
    for (var j = 0; j < 11; j++) {
      var bit = line[i + j] ? 1 : 0;
      if (bit !== FINDER_LIKE_A[j]) okA = false;
      if (bit !== FINDER_LIKE_B[j]) okB = false;
    }
    if (okA) count++;
    if (okB) count++;
  }
  return count;
}

function penaltyScore(m, size) {
  var score = 0;
  var r;
  var c;

  // 规则 1：连续同色模块（>= 5）
  for (r = 0; r < size; r++) {
    var runRow = 1;
    var runCol = 1;
    for (c = 1; c < size; c++) {
      if (m[r][c] === m[r][c - 1]) {
        runRow++;
      } else {
        if (runRow >= 5) score += 3 + (runRow - 5);
        runRow = 1;
      }
      if (m[c][r] === m[c - 1][r]) {
        runCol++;
      } else {
        if (runCol >= 5) score += 3 + (runCol - 5);
        runCol = 1;
      }
    }
    if (runRow >= 5) score += 3 + (runRow - 5);
    if (runCol >= 5) score += 3 + (runCol - 5);
  }

  // 规则 2：2x2 同色块
  for (r = 0; r < size - 1; r++) {
    for (c = 0; c < size - 1; c++) {
      var v = m[r][c];
      if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3;
    }
  }

  // 规则 3：行/列中的类定位图案
  for (r = 0; r < size; r++) {
    var rowLine = m[r];
    var colLine = [];
    for (c = 0; c < size; c++) colLine.push(m[c][r]);
    score += 40 * (countFinderLike(rowLine) + countFinderLike(colLine));
  }

  // 规则 4：深色比例偏离 50%
  var dark = 0;
  for (r = 0; r < size; r++) {
    for (c = 0; c < size; c++) {
      if (m[r][c]) dark++;
    }
  }
  var total = size * size;
  score += Math.floor(Math.abs((dark * 100) / total - 50) / 5) * 10;

  return score;
}

// ---------- 对外接口 ----------

// text: 待编码文本；ecLevel: 仅支持 'M'（其他值按 'M' 处理）
function createMatrix(text, ecLevel) {
  var content = text === undefined || text === null ? '' : String(text);
  var bytes = utf8Bytes(content);
  var version = chooseVersion(bytes.length);
  var size = version * 4 + 17;

  var dataCodewords = buildDataCodewords(bytes, version);
  var codewords = interleaveCodewords(dataCodewords, version);

  // 基础矩阵：功能图案（含版本信息）+ 未掩码数据
  var base = createMatrix2D(size, false);
  var reserved = createMatrix2D(size, false);
  placeFunctionPatterns(base, reserved, version, size);
  placeVersionInfo(base, size, version);
  placeData(base, reserved, codewords, size);

  // 逐个尝试 8 种掩码，取惩罚分最低者
  var bestMatrix = null;
  var bestScore = Infinity;
  for (var mask = 0; mask < 8; mask++) {
    var candidate = applyMask(base, reserved, size, mask);
    placeFormatInfo(candidate, size, mask);
    var score = penaltyScore(candidate, size);
    if (score < bestScore) {
      bestScore = score;
      bestMatrix = candidate;
    }
  }

  // 统一转换为布尔矩阵
  var matrix = [];
  for (var r = 0; r < size; r++) {
    var row = [];
    for (var c = 0; c < size; c++) row.push(bestMatrix[r][c] === true);
    matrix.push(row);
  }

  return { size: size, matrix: matrix };
}

module.exports = { createMatrix: createMatrix };
