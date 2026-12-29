/**
 * 通用工具：日志 / 随机 / 点击 / 无障碍节点 / 截图取色
 * 写法保持 ES5，兼容 AutoJs6 (Rhino) 与 Auto.js 4.x 常见 API。
 */
var state = require("./state.js");
var S = state.S;

var LOG_PATH = "";

/* ------------------------------ 数据目录 ------------------------------ */

var _dataDir = "";

/**
 * 找一个"当前应用真的能写"的数据目录。
 *   AutoJs6 里跑          → /sdcard/三角洲助手
 *   打包版 (targetSdk 37)  → /sdcard/Android/data/<包名>/files/三角洲助手
 *   授予了"所有文件访问"    → 仍然用 /sdcard/三角洲助手（和以前一样）
 */
function dataDir() {
  if (_dataDir) return _dataDir;
  var list = ["/sdcard/三角洲助手"];
  try {
    var ext = context.getExternalFilesDir(null);
    if (ext) list.push(String(ext) + "/三角洲助手");
  } catch (e) { /* ignore */ }
  try {
    list.push("/sdcard/Android/data/" + String(context.getPackageName()) + "/files/三角洲助手");
  } catch (e2) { /* ignore */ }

  for (var i = 0; i < list.length; i++) {
    try {
      files.ensureDir(list[i] + "/");
      var probe = list[i] + "/.w";
      files.write(probe, "1");
      files.remove(probe);
      _dataDir = list[i];
      return _dataDir;
    } catch (e3) { /* 不可写，试下一个 */ }
  }
  _dataDir = list[0];
  return _dataDir;
}

/** 打包版和 AutoJs6 版同时存在时，给文件名加包名后缀，避免日志/报告混在一起 */
function appSuffixed(name) {
  var pkg = "";
  try { pkg = String(context.getPackageName()); } catch (e) { return name; }
  if (!pkg || pkg.indexOf("autojs6") >= 0) return name; // AutoJs6 里保持原名
  var dot = name.lastIndexOf(".");
  var base = dot > 0 ? name.substring(0, dot) : name;
  var ext = dot > 0 ? name.substring(dot) : "";
  return base + "_" + pkg + ext;
}

function dataPath(name) {
  return dataDir() + "/" + appSuffixed(name);
}

/**
 * 共享文件路径：不加包名后缀。
 * 用于"进度记录 / 界面配置"这类**两个版本必须共用**的文件，
 * 避免 AutoJs6 版和打包版各存一份、互相看不到对方的数据。
 */
function dataPathShared(name) {
  return dataDir() + "/" + name;
}

/**
 * 只保留目录里最新的 keep 个 png（按文件名末尾的毫秒时间戳排序）。
 * 用于 debug/ 与 shots/，防止调试截图越积越多。
 */
function pruneDir(dir, keep) {
  var removed = 0;
  try {
    var names = files.listDir(dir, function (name) {
      return /\.png$/i.test(name);
    });
    var items = [];
    for (var i = 0; i < names.length; i++) {
      var m = String(names[i]).match(/(\d{10,})\.png$/i);
      items.push({
        name: names[i],
        t: m ? parseInt(m[1], 10) : 0
      });
    }
    items.sort(function (a, b) { return b.t - a.t; });
    for (var j = keep; j < items.length; j++) {
      try {
        files.remove(dir + "/" + items[j].name);
        removed++;
      } catch (e) { /* ignore */ }
    }
  } catch (e2) { /* ignore */ }
  return removed;
}

/* ------------------------------ 日志 ------------------------------ */

function pad2(n) {
  return n < 10 ? "0" + n : "" + n;
}

function nowTime() {
  var d = new Date();
  return pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
}

function nowStamp() {
  var d = new Date();
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) +
    " " + nowTime();
}

/** 文件大小（AutoJs6 没有 files.size，用 java.io.File 取） */
function fileSize(p) {
  try {
    var f = new java.io.File(String(p));
    return Number(f.length());
  } catch (e) {
    return -1;
  }
}

/** 设置日志文件（只传文件名，例如 "run.log"；目录自动选择可写位置） */
function setLogFile(name) {
  LOG_PATH = "";
  if (!name) return false;
  try {
    var p = dataPath(name);
    var dir = p.substring(0, p.lastIndexOf("/"));
    if (dir) files.ensureDir(dir + "/");

    // 启动前归档上一轮日志，避免被覆盖 —— 方便排查历史问题。
    // keepLogs: >0 保留最近 N 份；0 不归档（覆盖）；<0 永久保留（不清理）
    try {
      if (files.exists(p) && fileSize(p) > 0) {
        var keep = 5;
        try {
          if (S.cfg && S.cfg.debug && typeof S.cfg.debug.keepLogs === "number") {
            keep = S.cfg.debug.keepLogs;
          }
        } catch (eK) { keep = 5; }

        if (keep === 0) {
          try { files.remove(p); } catch (eD) { /* ignore */ }
        } else {
          // 用实际文件名做基准（例如 run_com.sjztool.app.log → run_com.sjztool.app_<ts>.log）
          var fileName = p.substring(p.lastIndexOf("/") + 1);
          var dot = fileName.lastIndexOf(".");
          var base = dot > 0 ? fileName.substring(0, dot) : fileName;
          var ext = dot > 0 ? fileName.substring(dot) : "";
          var archName = base + "_" + Date.now() + ext;
          var archPath = p.substring(0, p.lastIndexOf("/")) + "/" + archName;

          // AutoJS 的 files.rename(path, newName) 第二参数是"文件名"不是路径；
          // 这里优先用 files.move(完整路径)，失败再退回 rename(name)。
          var moved = false;
          try { moved = !!files.move(p, archPath); } catch (eM1) { moved = false; }
          if (!moved) {
            try { moved = !!files.rename(p, archName); } catch (eM2) { moved = false; }
          }
          if (!moved) {
            log("日志归档失败（不影响运行）: " + archName);
          } else if (keep > 0) {
            pruneLogs(base, ext, keep);   // <0 = 永久保留，不清理
          }
        }
      }
    } catch (e1) { /* 归档失败不影响主流程 */ }

    files.write(p, "===== 洲小工具 " + nowStamp() + " =====\n");
    LOG_PATH = p;
    return true;
  } catch (e) {
    return false;
  }
}

/** 只保留该前缀最新的 keep 份归档日志 */
function pruneLogs(base, ext, keep) {
  try {
    var dir = dataDir() + "/";
    var re = new RegExp("^" + base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "_(\\d+)" +
      ext.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$");
    var names = files.listDir(dir, function (n) { return re.test(n); });
    var arr = [];
    for (var i = 0; i < names.length; i++) {
      var m = String(names[i]).match(re);
      arr.push({ n: names[i], t: m ? parseInt(m[1], 10) : 0 });
    }
    arr.sort(function (a, b) { return b.t - a.t; });
    for (var j = keep; j < arr.length; j++) {
      try { files.remove(dir + arr[j].n); } catch (e) { /* ignore */ }
    }
  } catch (e2) { /* ignore */ }
}

function log(msg) {
  var line = "[" + nowTime() + "] " + msg;
  try { console.log(line); } catch (e) { /* ignore */ }
  if (LOG_PATH) {
    try { files.append(LOG_PATH, line + "\n"); } catch (e2) { /* ignore */ }
  }
}

function toastMsg(msg) {
  try { toast(String(msg)); } catch (e) { /* ignore */ }
}

function toastLog(msg) {
  toastMsg(msg);
  log(msg);
}

/* ------------------------------ 随机 ------------------------------ */

function randInt(min, max) {
  min = Math.ceil(min);
  max = Math.floor(max);
  if (max < min) {
    var t = min;
    min = max;
    max = t;
  }
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randFloat(min, max) {
  return Math.random() * (max - min) + min;
}

function chance(p) {
  return Math.random() < p;
}

function clamp(v, min, max) {
  return v < min ? min : (v > max ? max : v);
}

function sleepRand(minMs, maxMs) {
  sleep(randInt(minMs, maxMs));
}

/**
 * 拟人化随机等待：在 baseMs 附近按比例浮动（默认 0.82 ~ 1.32 倍），
 * 避免所有页面操作间隔完全固定。
 */
function sleepHuman(baseMs, spread) {
  var b = Number(baseMs) || 0;
  if (b <= 0) return;
  var enabled = true;
  try {
    if (S.cfg && S.cfg.ui && S.cfg.ui.humanDelay === false) enabled = false;
  } catch (e) { /* ignore */ }
  if (!enabled) {
    sleep(b);
    return;
  }
  var sp = (typeof spread === "number" && spread > 0) ? spread : 0.25;
  var lo = Math.max(120, Math.round(b * Math.max(0.5, 1 - sp * 0.7)));
  var hi = Math.max(lo + 50, Math.round(b * (1 + sp * 1.3)));
  sleep(randInt(lo, hi));
}

/** 近似中心聚集的随机偏移：范围 [-radius, +radius]，更偏向中心 */
function randOffset(radius) {
  var r = Math.abs(Number(radius) || 0);
  if (r <= 0) return 0;
  return Math.round((Math.random() - Math.random()) * r);
}

/* ------------------------------ 屏幕 ------------------------------ */

/**
 * 游戏是横屏：统一把长边当宽、短边当高。
 * 这样无论 device.width 报 1080 还是 2400，点按坐标系都是 2400x1080。
 */
function initScreen() {
  var w = 0, h = 0;
  try {
    w = device.width;
    h = device.height;
  } catch (e) { /* ignore */ }
  if (!w || !h) {
    w = 2400;
    h = 1080;
  }
  S.W = Math.max(w, h);
  S.H = Math.min(w, h);
  log("设备分辨率: " + w + "x" + h + " → 横屏基准 " + S.W + "x" + S.H);
}

/**
 * 当前真实屏幕尺寸（随旋转变化）。
 * 游戏是横屏，但 QQ 授权页 / QQ 账号列表是竖屏（1080x2400）。
 * 点按坐标、节点越界判断都必须用"这一刻"的真实宽高，否则所有 y>1080 的点
 * 都会被夹到 S.H 上，点空 —— 表现就是"一直点同意但没反应"。
 */
function liveSize() {
  var w = 0, h = 0;
  try { w = device.width; h = device.height; } catch (e) { /* ignore */ }
  if (!w || !h) return { w: S.W, h: S.H };
  return { w: w, h: h };
}

function screenOn() {
  try { return device.isScreenOn(); } catch (e) { return true; }
}

/** 比例坐标 → 像素坐标 */
function pt(fx, fy) {
  return { x: Math.round(fx * S.W), y: Math.round(fy * S.H) };
}

/* ------------------------------ 点击 ------------------------------ */

function defaultJitter() {
  try {
    if (S.cfg && S.cfg.ui && typeof S.cfg.ui.clickJitterPx === "number") {
      return Math.max(0, S.cfg.ui.clickJitterPx);
    }
  } catch (e) { /* ignore */ }
  return 6;
}

function clickAt(x, y, jitter) {
  var s = liveSize();
  var j = (typeof jitter === "number") ? jitter : defaultJitter();
  if (j > 0) {
    x += randOffset(j);
    y += randOffset(j);
  }
  x = Math.round(clamp(x, 2, s.w - 2));
  y = Math.round(clamp(y, 2, s.h - 2));
  var dur = randInt(48, 112);
  try {
    return press(x, y, dur);
  } catch (e) {
    try { return click(x, y); } catch (e2) { return false; }
  }
}

/** 在 OCR 识别框内部随机选点点击（落在中心 50% 区域内，避免固定点像素中心） */
function clickBox(item) {
  if (!item) return false;
  var jx = item.w ? Math.min(18, Math.max(4, Math.round(item.w * 0.25))) : defaultJitter();
  var jy = item.h ? Math.min(12, Math.max(3, Math.round(item.h * 0.25))) : defaultJitter();
  var x = item.cx + randOffset(jx);
  var y = item.cy + randOffset(jy);
  return clickAt(x, y, 0);
}

function pressAt(x, y, duration) {
  var s = liveSize();
  x = Math.round(clamp(x, 2, s.w - 2));
  y = Math.round(clamp(y, 2, s.h - 2));
  try {
    return press(x, y, duration || randInt(55, 115));
  } catch (e) {
    try { return click(x, y); } catch (e2) { return false; }
  }
}

/** 按比例坐标点一下，jitter 为随机抖动像素（模拟人手，避免每次同一像素） */
function clickPoint(fx, fy, jitter) {
  var p = pt(fx, fy);
  var j = (typeof jitter === "number") ? jitter : Math.max(6, defaultJitter());
  return clickAt(p.x + randOffset(j), p.y + randOffset(j), 0);
}

/** 点击后的固定节奏间隔 */
function gap() {
  var base = 800;
  try { base = S.cfg.timing.stepGapMs; } catch (e) { /* ignore */ }
  sleep(randInt(base, base + 500));
}

/* ------------------------------ 节点 ------------------------------ */

function boundsOf(node) {
  if (!node) return null;
  try { return node.bounds(); } catch (e) { return null; }
}

function rectWidth(b) { return b ? (b.right - b.left) : 0; }
function rectHeight(b) { return b ? (b.bottom - b.top) : 0; }
function rectCenterX(b) { return (b.left + b.right) / 2; }
function rectCenterY(b) { return (b.top + b.bottom) / 2; }

function isUsableNode(node) {
  if (!node) return false;
  var b = boundsOf(node);
  if (!b) return false;
  if (rectWidth(b) <= 0 || rectHeight(b) <= 0) return false;
  var s = liveSize();
  if (b.right <= 0 || b.bottom <= 0 || b.left >= s.w || b.top >= s.h) return false;
  try {
    if (!node.visibleToUser()) return false;
  } catch (e) {
    return false;
  }
  return true;
}

function findClickableAncestor(node, depth) {
  var cur = node;
  var max = depth || 4;
  for (var i = 0; i < max && cur; i++) {
    try {
      if (cur.clickable()) return cur;
    } catch (e) { /* ignore */ }
    try {
      cur = cur.parent();
    } catch (e2) {
      break;
    }
  }
  return null;
}

/** 点节点：先无障碍 click，再找可点父节点，最后按坐标手势 */
function clickNode(node) {
  if (!node) return false;
  try {
    if (node.clickable() && node.click()) return true;
  } catch (e) { /* ignore */ }
  var target = findClickableAncestor(node, 4);
  if (target) {
    try {
      if (target.click()) return true;
    } catch (e2) { /* ignore */ }
  }
  var b = boundsOf(node);
  if (!b) return false;
  return pressAt(rectCenterX(b), rectCenterY(b), randInt(45, 90));
}

/* ------------------------------ 等待 / 集合 ------------------------------ */

function waitFor(fn, timeoutMs, intervalMs) {
  var end = Date.now() + (timeoutMs || 1000);
  var step = intervalMs || 200;
  while (Date.now() < end) {
    try {
      if (fn()) return true;
    } catch (e) { /* ignore */ }
    sleep(step);
  }
  try { return !!fn(); } catch (e2) { return false; }
}

/** 选择器 find() 可能返回 Java 集合，统一转成 JS 数组 */
function toArray(collection) {
  var arr = [];
  if (!collection) return arr;
  try {
    for (var i = 0; i < collection.length; i++) {
      arr.push(collection[i]);
    }
  } catch (e) { /* ignore */ }
  return arr;
}

/* ------------------------------ 截图 / 取色 ------------------------------ */

var _capReady = false;
var _capWarned = false;
var _capDead = false;

/**
 * 申请/确认屏幕截图权限。
 * 关键: AutoJs6 6.8.0 申请截图权限时会启动系统的投屏确认页，
 *       必须 AutoJs6 处于前台才拉得起来，否则 5 秒后抛
 *       "Start activity to request screen capture timeout (5000ms)"。
 *       所以 main.js 在**拉起游戏之前**就调用它。
 */
/**
 * 唤醒屏幕并尝试解锁。
 * 锁屏状态下 App 无法把游戏拉到前台（会一直"等待进入前台超时"），
 * 所以每轮开始前先确保屏幕是亮的。
 * 返回 true = 屏幕已亮且看起来可操作。
 */
function wakeScreen() {
  var on = true;
  try {
    if (typeof device.isScreenOn === "function") on = !!device.isScreenOn();
  } catch (e) { on = true; }

  if (!on) {
    log("屏幕是灭的 → 唤醒");
    try { device.wakeUp(); } catch (e2) { /* ignore */ }
    sleep(900);
    // 无密码锁屏可以直接上滑解锁；有密码只能等用户
    try {
      var w = device.width;
      var h = device.height;
      swipe(w * 0.5, h * 0.82, w * 0.5, h * 0.28, 260);
      sleep(1000);
    } catch (e3) { /* ignore */ }
    try {
      if (typeof device.isScreenOn === "function") on = !!device.isScreenOn();
    } catch (e4) { on = true; }
  }
  return on;
}

function prepareCapture(retries) {
  if (_capReady) return true;
  if (_capDead) return false;
  var n = retries || 1;
  for (var i = 0; i < n; i++) {
    try {
      if (images.requestScreenCapture()) {
        _capReady = true;
        break;
      }
    } catch (e) {
      log("申请截图权限失败(" + (i + 1) + "): " + e);
    }
    if (!_capReady) {
      try {
        if (requestScreenCapture()) {
          _capReady = true;
          break;
        }
      } catch (e2) {
        log("申请截图权限失败(备用接口): " + e2);
      }
    }
    if (i < n - 1) sleep(1200);
  }

  if (!_capReady) {
    _capDead = true;
    _capWarned = true;
    log("没有屏幕截图权限：勾选框 / 颜色锚点 / OCR 全都不可用（只剩无障碍文字）");
    return false;
  }

  // 真正截一张验证（有的手机授权成功但首帧是空的）
  var probe = null;
  try { probe = images.captureScreen(); } catch (e3) { probe = null; }
  if (!probe) {
    _capDead = true;
    _capReady = false;
    _capWarned = true;
    log("截图权限拿到了但截不到图（可能被系统安全策略拦了）");
    return false;
  }
  log("截图权限: 可用（" + imgWidth(probe) + "x" + imgHeight(probe) + "）");
  return true;
}

function captureReady() {
  return _capReady && !_capDead;
}

function initCapture() {
  return prepareCapture(1);
}

function capture() {
  if (_capDead) return null;
  if (!initCapture()) return null;
  var img = null;
  try {
    img = images.captureScreen();
  } catch (e) {
    img = null;
  }
  if (!img) {
    // 会话中途断开（例如切到 QQ / 录音权限被系统收回）：
    // 本次运行不再尝试，避免反复弹"屏幕录制"授权框打断流程
    _capDead = true;
    _capReady = false;
    if (!_capWarned) {
      _capWarned = true;
      log("截图会话中断，本次运行不再尝试截图");
    }
    return null;
  }
  return img;
}

function imgWidth(img) {
  if (!img) return 0;
  try { if (img.width) return img.width; } catch (e) { /* ignore */ }
  try { return img.getWidth(); } catch (e2) { return 0; }
}

function imgHeight(img) {
  if (!img) return 0;
  try { if (img.height) return img.height; } catch (e) { /* ignore */ }
  try { return img.getHeight(); } catch (e2) { return 0; }
}

/**
 * 保存截图。
 * sub —— 子目录（可选）。失败截图一律传 "fail"：debug/ 根目录只保留最新 keepShots 张，
 * 会被启动时的清理删掉；debug/fail/ 单独保留，专门用来事后分析失败原因。
 */
function saveShot(img, name, sub) {
  if (!img) return "";
  // 名字像是"失败现场"的，自动落到 fail/ 子目录，避免被日常截图清理（只保留 12 张）冲掉
  if (!sub && /fail|missing|error|unknown|nobtn|buyfail/i.test(String(name || ""))) sub = "fail";
  var dirs = [];
  try {
    if (S.cfg && S.cfg.debug && S.cfg.debug.dir) dirs.push(S.cfg.debug.dir);
  } catch (e0) { /* ignore */ }
  dirs.push(dataDir() + "/debug");
  for (var i = 0; i < dirs.length; i++) {
    try {
      var dir = dirs[i] + (sub ? "/" + sub : "");
      files.ensureDir(dir + "/");
      var p = dir + "/" + name + ".png";
      images.save(img, p);
      log("截图已保存: " + p);
      return p;
    } catch (e) { /* 换下一个目录 */ }
  }
  log("截图保存失败（所有目录都不可写）");
  return "";
}

/** 截图的真实尺寸（横竖屏会变，取色一律以它为准） */
function imgSize(img) {
  var w = imgWidth(img);
  var h = imgHeight(img);
  if (!w || !h) {
    w = S.W;
    h = S.H;
  }
  return { w: w, h: h };
}

/** 截图是不是横屏（游戏在横屏时才是） */
function isLandscape(img) {
  var s = imgSize(img);
  return s.w >= s.h;
}

/**
 * 在矩形内按 step 抽样统计颜色像素数。
 * kind: "green"(微信绿) | "blue"(QQ 蓝) | "white"(近白)
 * 返回命中数；无法截图返回 -1。
 */
function colorCount(img, cx, cy, halfW, halfH, step, kind) {
  if (!img) return -1;
  var s = imgSize(img);
  var x0 = Math.max(0, Math.round(cx - halfW));
  var x1 = Math.min(s.w - 1, Math.round(cx + halfW));
  var y0 = Math.max(0, Math.round(cy - halfH));
  var y1 = Math.min(s.h - 1, Math.round(cy + halfH));
  var st = step || 2;
  var hits = 0;
  for (var y = y0; y <= y1; y += st) {
    for (var x = x0; x <= x1; x += st) {
      var c;
      try { c = images.pixel(img, x, y); } catch (e) { continue; }
      var r = colors.red(c), g = colors.green(c), b = colors.blue(c);
      if (kind === "green") {
        if (g > 150 && g - r > 60 && g - b > 40) hits++;
      } else if (kind === "blue") {
        if (b > 110 && b - r > 35 && b - g > 10) hits++;
      } else {
        if (r > 120 && g > 120 && b > 120) hits++;
      }
    }
  }
  return hits;
}

/** 抽样区域内近白像素占比（用于判断勾选框是否打勾） */
function whiteRatio(img, cx, cy, halfW, halfH, step) {
  if (!img) return -1;
  var s = imgSize(img);
  var x0 = Math.max(0, Math.round(cx - halfW));
  var x1 = Math.min(s.w - 1, Math.round(cx + halfW));
  var y0 = Math.max(0, Math.round(cy - halfH));
  var y1 = Math.min(s.h - 1, Math.round(cy + halfH));
  var st = step || 2;
  var total = 0, hits = 0;
  for (var y = y0; y <= y1; y += st) {
    for (var x = x0; x <= x1; x += st) {
      var c;
      try { c = images.pixel(img, x, y); } catch (e) { continue; }
      total++;
      if (colors.red(c) > 120 && colors.green(c) > 120 && colors.blue(c) > 120) hits++;
    }
  }
  if (!total) return -1;
  return hits / total;
}

/**
 * 全屏平均亮度（抽样，便宜）。
 * 用途: 全屏弹窗/遮罩会把整屏压暗（实测弹窗 ~32，大厅 ~60，模式页 ~57）。
 */
function meanLum(img, step) {
  if (!img) return -1;
  var s = imgSize(img);
  var st = step || 48;
  var total = 0, n = 0;
  for (var y = 0; y < s.h; y += st) {
    for (var x = 0; x < s.w; x += st) {
      var c;
      try { c = images.pixel(img, x, y); } catch (e) { continue; }
      total += (colors.red(c) * 299 + colors.green(c) * 587 + colors.blue(c) * 114) / 1000;
      n++;
    }
  }
  return n ? (total / n) : -1;
}

module.exports = {
  dataDir: dataDir,
  dataPath: dataPath,
  dataPathShared: dataPathShared,
  pruneDir: pruneDir,
  log: log,
  setLogFile: setLogFile,
  toastMsg: toastMsg,
  toastLog: toastLog,
  randInt: randInt,
  randFloat: randFloat,
  chance: chance,
  clamp: clamp,
  sleepRand: sleepRand,
  sleepHuman: sleepHuman,
  randOffset: randOffset,
  initScreen: initScreen,
  liveSize: liveSize,
  screenOn: screenOn,
  pt: pt,
  clickAt: clickAt,
  clickBox: clickBox,
  pressAt: pressAt,
  clickPoint: clickPoint,
  gap: gap,
  boundsOf: boundsOf,
  rectWidth: rectWidth,
  rectHeight: rectHeight,
  rectCenterX: rectCenterX,
  rectCenterY: rectCenterY,
  isUsableNode: isUsableNode,
  clickNode: clickNode,
  waitFor: waitFor,
  toArray: toArray,
  capture: capture,
  wakeScreen: wakeScreen,
  prepareCapture: prepareCapture,
  captureReady: captureReady,
  saveShot: saveShot,
  imgWidth: imgWidth,
  imgHeight: imgHeight,
  imgSize: imgSize,
  isLandscape: isLandscape,
  colorCount: colorCount,
  meanLum: meanLum,
  whiteRatio: whiteRatio
};
