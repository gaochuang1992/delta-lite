/**
 * 界面识别：文字快照 / 文本点击 / OCR 兜底 / 勾选框与颜色锚点校验
 */
var util = require("./util.js");
var ocrMod = require("./ocr.js");
var notify = require("./notify.js");
var S = require("./state.js").S;

var SECURITY_RE = /临时封禁|永久封禁|第三方作弊|作弊插件|账号封禁|违规封禁|已被封禁|需要进行安全验证|暂时限制[^\n]{0,16}(交易行|市场|匹配)|解除受限|账号异常[^\n]{0,12}封禁|SECURITY[\s\S]{0,40}(封禁|第三方|作弊|插件|违规|安全验证)/i;

/**
 * 安全/封禁弹窗熔断检测：
 * 一旦屏幕文字命中安全提示或封禁关键词，立刻置 S.securityTripped=true、停止 S.running、
 * 保存现场截图并发送推送告警，避免继续重试或切登其他账号。
 */
function checkSecurityPopup(poolText, accountLabel) {
  if (S.securityTripped) return true;
  var txt = String(poolText || "");
  if (!txt) return false;
  if (!SECURITY_RE.test(txt)) return false;

  var snippet = txt.replace(/\s+/g, " ").trim().slice(0, 180);
  S.securityTripped = true;
  S.securityReason = snippet;
  S.running = false;

  util.log("⛔ 检测到安全/封禁提示弹窗 → 立即熔断停止脚本，不再重试或切换账号！");
  util.log("   识别内容: " + snippet);
  try {
    var img = util.capture();
    if (img) util.saveShot(img, "security-alert-" + Date.now(), "fail");
  } catch (eImg) { /* ignore */ }
  try { notify.notifySecurityAlert(accountLabel || "", snippet); } catch (eN) { /* ignore */ }
  try { util.toastMsg("检测到安全提示弹窗，已立即熔断停止"); } catch (eT) { /* ignore */ }
  return true;
}

var _lastAnchor = null;
var _lastAnchorAt = 0;
var _lastCheckbox = null;
var _lastCheckboxAt = 0;

/* ------------------------------ 基础 ------------------------------ */

/** 当前前台包名（模块内不能声明同名函数，否则会覆盖全局 currentPackage） */
function foregroundPackage() {
  try { return String(currentPackage()); } catch (e) { return ""; }
}

/** 当前窗口的文字 + 描述快照 */
function snapshot() {
  var texts = [];
  var descs = [];
  try {
    var ns = util.toArray(textMatches(/.+/).find());
    for (var i = 0; i < ns.length; i++) {
      var t = "";
      try { t = String(ns[i].text()); } catch (e) { t = ""; }
      if (t) texts.push(t);
    }
  } catch (e1) { /* ignore */ }
  try {
    var ds = util.toArray(descMatches(/.+/).find());
    for (var j = 0; j < ds.length; j++) {
      var d = "";
      try { d = String(ds[j].desc()); } catch (e) { d = ""; }
      if (d) descs.push(d);
    }
  } catch (e2) { /* ignore */ }
  return { texts: texts, descs: descs, all: texts.concat(descs) };
}

/** 文字池（无障碍优先，空则用 OCR） */
function pool() {
  var snap = snapshot();
  var all = snap.all.join("\n");
  if (!all && S.cfg && S.cfg.ui.useOcr) all = ocrPool();
  S.lastPool = all;
  if (all) checkSecurityPopup(all, S.currentAccountLabel || "");
  return all;
}

function has(re) {
  try { return re.test(pool()); } catch (e) { return false; }
}

/* ------------------------------ 点击 ------------------------------ */

/** 这个节点是不是属于我们自己 APP（自己界面的文字不能当游戏/QQ 的按钮点） */
function isOwnNode(n) {
  try {
    var pkg = String(n.packageName() || "");
    var me = "";
    try { me = String(context.getPackageName()); } catch (e1) { me = ""; }
    return !!(pkg && me && pkg === me);
  } catch (e) {
    return false;
  }
}

function pickNode(collection, maxLen) {
  var limit = maxLen || 30;
  var arr = util.toArray(collection);
  for (var i = 0; i < arr.length; i++) {
    var n = arr[i];
    if (!util.isUsableNode(n)) continue;
    if (isOwnNode(n)) continue;          // ← 自己界面的文字一律跳过
    var t = "";
    try { t = String(n.text() || n.desc() || ""); } catch (e) { t = ""; }
    if (t && t.length > limit) continue;
    return n;
  }
  return null;
}

/**
 * 按文字点击。
 * 顺序：完全匹配 → 包含 → contentDescription。
 * maxLen 用来过滤长句（避免把"我已详细阅读并同意…"当成"同意"按钮）。
 */
function tapText(name, maxLen) {
  if (!name) return false;
  var n = null;
  try { n = pickNode(text(name).find(), maxLen); } catch (e) { /* ignore */ }
  if (!n) { try { n = pickNode(textContains(name).find(), maxLen); } catch (e2) { /* ignore */ } }
  if (!n) { try { n = pickNode(desc(name).find(), maxLen); } catch (e3) { /* ignore */ } }
  if (!n) { try { n = pickNode(descContains(name).find(), maxLen); } catch (e4) { /* ignore */ } }
  if (!n) return false;
  return util.clickNode(n);
}

/** 依次尝试多个文案 */
function tapAny(names, maxLen) {
  for (var i = 0; i < names.length; i++) {
    if (tapText(names[i], maxLen)) return names[i];
  }
  return "";
}

/** 用正则点第一个匹配的短文本节点 */
function tapRegex(re, maxLen) {
  var limit = maxLen || 12;
  try {
    var arr = util.toArray(textMatches(re).find());
    for (var i = 0; i < arr.length; i++) {
      var n = arr[i];
      if (!util.isUsableNode(n)) continue;
      var t = "";
      try { t = String(n.text() || ""); } catch (e) { t = ""; }
      if (!t || t.length > limit) continue;
      if (util.clickNode(n)) return t;
    }
  } catch (e1) { /* ignore */ }
  try {
    var ds = util.toArray(descMatches(re).find());
    for (var j = 0; j < ds.length; j++) {
      if (util.isUsableNode(ds[j]) && util.clickNode(ds[j])) return "desc";
    }
  } catch (e2) { /* ignore */ }
  return "";
}

/** 当前界面所有短文本，用于日志 */
function briefTexts(limit) {
  var snap = snapshot();
  var out = [];
  for (var i = 0; i < snap.all.length && out.length < (limit || 12); i++) {
    var t = snap.all[i].replace(/\s+/g, " ").trim();
    if (t && t.length <= 20) out.push(t);
  }
  return out;
}

/* ------------------------------ OCR（可选） ------------------------------ */

/** 整屏 OCR 文字（拼成一段，给状态识别用） */
function ocrPool() {
  if (!S.cfg || !S.cfg.ui.useOcr) return "";
  if (!ocrMod.available()) return "";
  var arr = ocrMod.texts();
  return arr.join("\n");
}

/** 用 OCR 找到文字并点它（登录页这种读不到无障碍节点的界面靠它） */
function ocrTap(re) {
  if (!S.cfg || !S.cfg.ui.useOcr) return false;
  if (!ocrMod.available()) return false;
  var hit = ocrMod.findTap(re);
  if (hit) {
    util.log("OCR 命中『" + hit.text + "』 @(" + Math.round(hit.cx) + "," + Math.round(hit.cy) + ")");
    return true;
  }
  return false;
}

/* ------------------------------ 视觉校验 ------------------------------ */

/**
 * 协议勾选框状态：true 已勾选 / false 未勾选 / null 判断不了（无截图权限或颜色异常）
 * 判定依据：勾选后框内出现白色对勾，近白像素占比明显升高（实测 0.17 vs 0.00）。
 */
function checkboxChecked(force) {
  var now = Date.now();
  if (!force && _lastCheckbox !== null && now - _lastCheckboxAt < 1500) return _lastCheckbox;
  var c = S.cfg;
  if (!c.ui.useScreenshot) return null;
  var img = util.capture();
  if (!img) return null;
  if (!util.isLandscape(img)) {
    util.log("截图是竖屏（游戏还没切到横屏），跳过勾选框判断");
    return null;
  }
  var size = util.imgSize(img);
  var cx = c.points.agreementBox[0] * size.w;
  var cy = c.points.agreementBox[1] * size.h;
  var hw = 0.0085 * size.w;
  var hh = 0.0170 * size.h;
  var ratio = util.whiteRatio(img, cx, cy, hw, hh, 2);
  var st = null;
  if (ratio >= 0) {
    util.log("勾选框近白像素占比: " + ratio.toFixed(3));
    if (ratio > 0.06) st = true;
    else if (ratio < 0.02) st = false;
  }
  _lastCheckbox = st;
  _lastCheckboxAt = now;
  return st;
}

/**
 * 登录页颜色锚点：微信图标(绿) + QQ图标(蓝) 同时命中才算登录页。
 * 返回 true / false / null(没有截图权限，无法判断)
 */
function loginAnchorVisible(force) {
  var now = Date.now();
  if (!force && _lastAnchor !== null && now - _lastAnchorAt < 1500) return _lastAnchor;
  var c = S.cfg;
  if (!c.ui.useScreenshot) return null;
  var img = util.capture();
  if (!img) return null;
  if (!util.isLandscape(img)) {
    util.log("截图是竖屏（游戏还没切到横屏），跳过颜色锚点判断");
    return null;
  }
  var size = util.imgSize(img);
  var a = c.anchors;
  var rw = a.radius[0] * size.w;
  var rh = a.radius[1] * size.h;
  var wx = a.wechatIcon[0] * size.w;
  var wy = a.wechatIcon[1] * size.h;
  var qx = a.qqIcon[0] * size.w;
  var qy = a.qqIcon[1] * size.h;
  var green = util.colorCount(img, wx, wy, rw, rh, 2, "green");
  var blue = util.colorCount(img, qx, qy, rw, rh, 2, "blue");
  var ok = (green >= a.minHits && blue >= a.minHits);
  util.log("登录页颜色锚点: 微信绿=" + green + " QQ蓝=" + blue + " → " + (ok ? "是登录页" : "不像登录页"));
  _lastAnchor = ok;
  _lastAnchorAt = now;
  return ok;
}

/* ------------------------------ 调试：节点树 ------------------------------ */

function nodeInfo(node) {
  var info = { text: "", desc: "", cls: "", clickable: false, bounds: "" };
  try { info.text = String(node.getText() || ""); } catch (e) { /* ignore */ }
  try { info.desc = String(node.getContentDescription() || ""); } catch (e2) { /* ignore */ }
  try { info.cls = String(node.getClassName() || ""); } catch (e3) { /* ignore */ }
  try { info.clickable = !!node.isClickable(); } catch (e4) { /* ignore */ }
  try {
    var r = new android.graphics.Rect();
    node.getBoundsInScreen(r);
    info.bounds = "[" + r.left + "," + r.top + "][" + r.right + "," + r.bottom + "]";
  } catch (e5) { /* ignore */ }
  return info;
}

function walk(node, depth, out, limit) {
  if (!node || out.length >= limit) return;
  var info = nodeInfo(node);
  if (info.text || info.desc) {
    info.depth = depth;
    out.push(info);
  }
  var n = 0;
  try { n = node.getChildCount(); } catch (e) { n = 0; }
  for (var i = 0; i < n; i++) {
    var child = null;
    try { child = node.getChild(i); } catch (e2) { child = null; }
    if (child) walk(child, depth + 1, out, limit);
  }
}

/** 导出可访问性节点树（probe 用） */
function dumpTree() {
  var out = [];
  var root = null;
  try {
    if (auto.service) root = auto.service.getRootInActiveWindow();
  } catch (e) { /* ignore */ }
  if (!root) {
    try { root = auto.root; } catch (e2) { /* ignore */ }
  }
  if (root) {
    walk(root, 0, out, 600);
    return out;
  }
  // 兜底：用选择器枚举
  try {
    var ns = util.toArray(classNameMatches(/.+/).find());
    for (var i = 0; i < ns.length && out.length < 300; i++) {
      var n = ns[i];
      out.push({
        text: (function () { try { return String(n.text() || ""); } catch (e) { return ""; } })(),
        desc: (function () { try { return String(n.desc() || ""); } catch (e) { return ""; } })(),
        cls: (function () { try { return String(n.className() || ""); } catch (e) { return ""; } })(),
        clickable: false,
        bounds: ""
      });
    }
  } catch (e3) { /* ignore */ }
  return out;
}

module.exports = {
  foregroundPackage: foregroundPackage,
  snapshot: snapshot,
  pool: pool,
  has: has,
  tapText: tapText,
  tapAny: tapAny,
  tapRegex: tapRegex,
  briefTexts: briefTexts,
  ocrPool: ocrPool,
  ocrTap: ocrTap,
  checkboxChecked: checkboxChecked,
  loginAnchorVisible: loginAnchorVisible,
  checkSecurityPopup: checkSecurityPopup,
  dumpTree: dumpTree
};
