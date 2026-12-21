/**
 * OCR 封装（AutoJs6 6.8.0 的 OCR 由外部插件提供）
 * ------------------------------------------------------------------
 * 依赖: 插件中心安装并启用、授权以下任一插件
 *   - Rapid OCR (PP-OCRv6)
 *   - Paddle OCR
 *   - ML Kit OCR
 *
 * 用法:
 *   if (ocrMod.available()) {
 *     ocrMod.texts();            // 当前屏幕所有文字(字符串数组)
 *     ocrMod.items();            // 带坐标的结果 [{text,x,y,w,h,cx,cy,conf}]
 *     ocrMod.findTap(/QQ\s*登录/);  // 找到文字并点它的中心
 *   }
 *
 * 说明:
 *   - 结果按 1.4 秒缓存，避免循环里反复识别拖慢节奏
 *   - 插件缺失/未启用时不抛异常，只返回空数组，日志里给出原因
 */
var util = require("./util.js");

var HOST_PKG = "io.github.supermonster003.autojs6.plugin.rapidocr.ppocrv6";

var _reason = "";
var _failUntil = 0;      // 失败冷却：这段时间内不再尝试（避免每轮都卡住）
var _lastFailAt = 0;     // 最近一次真正失败的时间
var _wakeTried = false;  // 本次运行是否已尝试唤醒插件
var _cacheTexts = null;
var _cacheItems = null;
var _cacheAt = 0;
var CACHE_MS = 1400;
var FAIL_COOLDOWN_MS = 10000;

/**
 * 唤醒插件。
 * 新装的插件没被启动过时，系统会把它标成 stopped，AutoJs6 绑不上它的 Service，
 * 报 "bindService failed ... stopped=true"。插件自带 WakeActivity 专门清这个状态，
 * 但它受 org.autojs.permission.PLUGIN 保护，只有 AutoJs6 能拉起（adb shell 会被拒）。
 */
function wake() {
  _wakeTried = true;
  try {
    app.startActivity({
      action: "org.autojs.plugin.action.WAKE",
      packageName: HOST_PKG
    });
    util.log("已尝试唤醒 OCR 插件（清 stopped 状态）");
    sleep(1500);
    return true;
  } catch (e) {
    util.log("唤醒 OCR 插件失败: " + e);
    return false;
  }
}

function isPluginError(msg) {
  return msg.indexOf("bindService") >= 0 ||
    msg.indexOf("未找到可用") >= 0 ||
    msg.indexOf("插件") >= 0 ||
    msg.indexOf("stopped=true") >= 0;
}

function fail(e) {
  var msg = String(e);
  _reason = msg;
  _lastFailAt = Date.now();
  _failUntil = Date.now() + FAIL_COOLDOWN_MS;
  util.log("OCR 失败: " + (msg.length > 140 ? msg.slice(0, 140) + "…" : msg));
  if (isPluginError(msg) && !_wakeTried) wake();
}

/**
 * 最近是否真的识别失败过。
 * 注意 ocr.mode 只表示"配置了哪个引擎"，插件服务绑不上时它照样返回 rapid，
 * 所以不能只看 available()，还要看这个。
 */
function recentlyFailed(ms) {
  if (!_lastFailAt) return false;
  return (Date.now() - _lastFailAt) < (ms || 60000);
}

/** 真正可用 = 有引擎 + 最近没连续失败 */
function healthy(ms) {
  return available() && !recentlyFailed(ms);
}

/** 插件是否可用 */
function available() {
  if (Date.now() < _failUntil) return false;
  try {
    if (typeof ocr === "undefined" || !ocr) {
      _reason = "没有 ocr 对象";
      return false;
    }
    if (typeof ocr.recognizeText !== "function") {
      _reason = "ocr.recognizeText 不存在";
      return false;
    }
    var mode = "";
    try { mode = String(ocr.mode || ""); } catch (e) { mode = ""; }
    if (!mode) {
      _reason = "没有可用引擎（插件未启用/未被唤醒）";
      // 第一次发现引擎为空时，顺手唤醒一次插件再试
      if (!_wakeTried) {
        wake();
        try { mode = String(ocr.mode || ""); } catch (e2) { mode = ""; }
      }
      if (!mode) return false;
    }
    return true;
  } catch (e3) {
    _reason = String(e3);
    return false;
  }
}

function engineName() {
  try { return String(ocr.mode || "(无)"); } catch (e) { return "(读取失败)"; }
}

function reason() { return _reason; }

/** 兼容不同引擎的字段名 */
function pickText(o) {
  return String(o.label || o.text || o.words || o.value || "").trim();
}

/** 兼容 Rect / 普通对象两种 bounds */
function pickRect(o) {
  var b = o.bounds || o.rect || o.box || null;
  if (!b) return null;
  if (typeof b.left !== "undefined" && typeof b.top !== "undefined") {
    return { x: b.left, y: b.top, w: b.right - b.left, h: b.bottom - b.top };
  }
  if (typeof b.x !== "undefined") {
    return { x: b.x, y: b.y, w: b.width || 0, h: b.height || 0 };
  }
  return null;
}

function readCache() {
  if (_cacheItems && Date.now() - _cacheAt < CACHE_MS) return true;
  return false;
}

/** 识别整屏，返回带坐标的结果 */
function items(img, force) {
  if (!available()) return [];
  if (!force && readCache()) return _cacheItems;
  var im = img || util.capture();
  if (!im) return [];
  var out = [];
  try {
    var rs = util.toArray(ocr.detect(im));
    for (var i = 0; i < rs.length; i++) {
      var o = rs[i];
      var t = pickText(o);
      if (!t) continue;
      var r = pickRect(o) || { x: 0, y: 0, w: 0, h: 0 };
      out.push({
        text: t,
        x: r.x, y: r.y, w: r.w, h: r.h,
        cx: r.x + r.w / 2, cy: r.y + r.h / 2,
        conf: (typeof o.confidence === "number") ? o.confidence : -1
      });
    }
  } catch (e) {
    fail(e);
    return [];
  }
  _cacheItems = out;
  _cacheAt = Date.now();
  _cacheTexts = null;
  return out;
}

/** 识别整屏，只返回文字 */
function texts(img, force) {
  if (!available()) return [];
  if (!force && _cacheTexts && Date.now() - _cacheAt < CACHE_MS) return _cacheTexts;
  var im = img || util.capture();
  if (!im) return [];
  var out = [];
  try {
    var rs = util.toArray(ocr.recognizeText(im));
    for (var i = 0; i < rs.length; i++) {
      var s = String(rs[i] || "").trim();
      if (s) out.push(s);
    }
  } catch (e) {
    fail(e);
    return [];
  }
  _cacheTexts = out;
  _cacheAt = Date.now();
  _cacheItems = null;
  return out;
}

/** 在识别结果里找第一个匹配的文字框 */
function find(re) {
  var list = items();
  for (var i = 0; i < list.length; i++) {
    if (re.test(list[i].text)) return list[i];
  }
  return null;
}

/** 找到文字并点它的中心；返回命中的条目，没找到返回 null */
function findTap(re) {
  var hit = find(re);
  if (!hit || !hit.cx || !hit.cy) return null;
  util.clickAt(hit.cx, hit.cy);
  return hit;
}

function clearCache() {
  _cacheItems = null;
  _cacheTexts = null;
  _cacheAt = 0;
}

/**
 * 探活：插件"已启用"不等于"服务能绑上"。
 * MIUI 会拦 AutoJs6 拉起插件的 OcrService（logcat: WakePathChecker MIUILOG-AutoStart Reject），
 * 此时 ocr.mode 仍然是 rapid，但每次识别都抛
 * "未找到可用且已启用的 ... 插件变体 ... stopped=true"。
 *
 * 注意：不要用 images.create() 造测试图 —— 打包运行时没有这个函数
 * （会抛 TypeError: 无法找到函数 create.，把好好的内置 OCR 误判成坏掉）。
 * 这里一律用真实截图，没有截图就不下结论（返回 true，避免误杀）。
 */
function ping(img) {
  if (!available()) return false;
  var im = img || null;
  var own = false;
  if (!im) {
    try { im = util.capture(); own = true; } catch (eCap) { im = null; }
  }
  if (!im) {
    _reason = "没有可用截图，跳过探活";
    return true;
  }
  try {
    ocr.detect(im);
    _lastFailAt = 0;
    return true;
  } catch (e) {
    // 只有「插件/服务绑不上」才算 OCR 不可用；
    // 其它异常（比如某个 API 在当前运行时不支持）一律忽略，绝不能因此把好用的 OCR 判死。
    if (!isPluginError(String(e))) {
      util.log("OCR 探活异常（非插件问题，忽略）: " + String(e).slice(0, 120));
      return true;
    }
    fail(e);
    return false;
  } finally {
    if (own) { try { im.recycle(); } catch (e2) { /* ignore */ } }
  }
}

/** 一行摘要，写日志/报告用 */
function summary() {
  var ok = available();
  return "engine=" + (ok ? engineName() : "(不可用)") +
    " reason=" + (_reason || "-") +
    " cooldown=" + (Date.now() < _failUntil ? "冷却中" : "正常") +
    " 最近失败=" + (_lastFailAt ? new Date(_lastFailAt).toLocaleTimeString() : "无") +
    " woke=" + (_wakeTried ? "是" : "否");
}

module.exports = {
  available: available,
  healthy: healthy,
  recentlyFailed: recentlyFailed,
  engineName: engineName,
  reason: reason,
  items: items,
  texts: texts,
  find: find,
  findTap: findTap,
  clearCache: clearCache,
  ping: ping,
  summary: summary,
  wake: wake,
  HOST_PKG: HOST_PKG
};
