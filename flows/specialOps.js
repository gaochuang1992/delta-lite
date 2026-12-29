/**
 * 特勤处：收取 + 补产
 * ------------------------------------------------------------------
 * 已确认的机制（真机抓图验证）:
 *   - 总览 4 个制造台: 技术中心 / 工作台 / 制药台 / 防具台
 *   - 点「标题」= 升级页；点「物品区（标题下方约 170px）」= 制造页
 *   - 制造页右下角同一个按钮位，文字有三态:
 *        一键补齐  = 材料不足，点了弹「一键补齐清单」，再点金额确认购买
 *        生产      = 材料齐了，点了立刻开始（无二次确认）
 *        中止      = 正在生产
 *   - 制造完成后点物品区 → 弹「获得奖励」→ 点空白跳过 = 收取
 *   - 列表按「价格」排序，默认选中第一项；用户会把想造的置顶
 */
var util = require("../lib/util.js");
var ui = require("../lib/ui.js");
var ocrMod = require("../lib/ocr.js");
var craftState = require("../lib/craftState.js");
var craftCatalog = require("../lib/craftCatalog.js");
var notify = require("../lib/notify.js");
var S = require("../lib/state.js").S;

var STATIONS = craftCatalog.STATIONS;
var DEFAULT_TARGET = "__DEFAULT__";

/** 右下角动作按钮（一键补齐 / 生产 / 中止）的固定位置 */
var BTN = [0.863, 0.919];
/** 「一键补齐清单」里的确认购买按钮位置 */
var BUY_CONFIRM = [0.505, 0.823];

var RE = {
  overview: /进入特勤处|升级制造/,
  lobby: /行前备战/,
  reward: /获得奖励|点击空白跳过/,
  // 制造页特征：已解锁列表 / 参考价格 / 剩余时间 / 中止 / 一键补齐 / 仓库数量 / 材料
  // 注意不能放宽泛的「生产」——总览卡片描述里有「生产枪械和配件。」
  stationPage: /已解锁|参考价格|剩余时间|中止|一键补齐|仓库数量|材料/,
  collect: /收取|领取/,
  action: /一键补齐|生产|中止/
};

function cfg() { return S.cfg; }

function text() { return ui.pool(); }

function findText(re) {
  if (!ocrMod.available()) return null;
  var list = ocrMod.items();
  for (var i = 0; i < list.length; i++) {
    if (re.test(list[i].text)) return list[i];
  }
  return null;
}

/** 找右下角的动作按钮 */
function actionButton() {
  if (!ocrMod.available()) return null;
  var list = ocrMod.items();
  for (var i = 0; i < list.length; i++) {
    var it = list[i];
    if (it.cx < S.W * 0.68 || it.cy < S.H * 0.80) continue;
    if (RE.action.test(it.text)) return it;
  }
  return null;
}

function tapBlank() {
  var hit = findText(/点击空白跳过/);
  if (hit) {
    util.clickBox(hit);
    return true;
  }
  util.clickAt(S.W * 0.5, S.H * 0.93, 26);
  return false;
}

function isOverview() { return RE.overview.test(text()); }
function inLobby() { return RE.lobby.test(text()); }

function waitFor(fn, ms) {
  var end = Date.now() + ms;
  while (Date.now() < end && S.running) {
    if (fn()) return true;
    sleep(900);
  }
  return fn();
}

function enterOverview() {
  if (isOverview()) return true;
  // 刚进大厅时 UI 可能还在加载/被活动横幅挡住，单次 OCR 很容易读空 → 多等几秒，必要时点掉活动弹窗 X
  var hit = null;
  var startedAt = Date.now();
  var end = startedAt + 15000;
  var lastDismiss = 0;
  while (Date.now() < end && S.running) {
    hit = findText(/特勤处/);
    if (hit) break;
    // 超过 3 秒仍看不到「特勤处」且不在大厅里 → 检查是否被迟到的全屏活动弹窗挡住
    if (cfg().ui.dismissPopup && Date.now() - startedAt > 3000 && Date.now() - lastDismiss > 4000 && !inLobby()) {
      var img = util.capture();
      if (img) {
        var p = cfg().points;
        var wc = util.colorCount(img, p.popupClose[0] * S.W, p.popupClose[1] * S.H,
          0.018 * S.W, 0.026 * S.H, 1, "white");
        if (wc >= 40) {
          util.log("进特勤处前检测到疑似活动弹窗（右上角白点 " + wc + "）→ 点掉它");
          util.clickPoint(p.popupClose[0], p.popupClose[1], 4);
          lastDismiss = Date.now();
          sleep(1600);
          continue;
        }
      }
    }
    sleep(1200);
  }
  if (!hit) {
    util.log("大厅里找不到「特勤处」入口（重试 15s 仍没读到）");
    return false;
  }
  util.clickBox(hit);
  util.log("点「特勤处」@(" + Math.round(hit.cx) + "," + Math.round(hit.cy) + ")");
  return waitFor(isOverview, 15000);
}

function backToLobby() {
  for (var i = 1; i <= 4; i++) {
    if (inLobby()) return true;
    util.log("返回大厅（第 " + i + " 次）");
    try { back(); } catch (e) { /* ignore */ }
    util.sleepHuman(1500);
  }
  return inLobby();
}

/** 该账号是否允许补产 */
function craftAllowed(account) {
  var c = cfg().craft || {};
  if (!c.enabled) return false;
  var only = c.onlyAccounts || [];
  if (!only.length) return true;
  var uin = (account && account.uin) || "";
  var name = (account && account.name) || "";
  for (var i = 0; i < only.length; i++) {
    if (only[i] === uin || (name && only[i] === name)) return true;
  }
  return false;
}

/**
 * 读取制造页左列中当前可见的「已解锁」物品条目。
 * 返回 { items: [{text, x, y, cx, cy, ...}], hasLocked: boolean }
 */
function leftListInfo(forceOcr) {
  var out = { items: [], hasLocked: false };
  if (!ocrMod.available()) return out;
  var list = ocrMod.items(null, !!forceOcr);
  var lockedY = 0;
  var i, it;

  // 先找「未解锁」分隔标题，避免把未解锁的图纸也扫进去
  for (i = 0; i < list.length; i++) {
    it = list[i];
    if (it.cx > S.W * 0.25) continue;
    if (it.cy < S.H * 0.175 || it.cy > S.H * 0.97) continue;
    if (/未解锁/.test(it.text)) {
      if (!lockedY || it.cy < lockedY) lockedY = it.cy;
    }
  }
  if (lockedY > 0) out.hasLocked = true;

  for (i = 0; i < list.length; i++) {
    it = list[i];
    // 左列文字起始 x 约 0.105*W（左侧是物品图标），中心 cx 在 0.13~0.25*W
    if (it.x < S.W * 0.085) continue;
    if (it.cx > S.W * 0.275) continue;
    if (it.cy < S.H * 0.175 || it.cy > S.H * 0.965) continue;
    if (lockedY > 0 && it.cy > lockedY - 10) continue;

    var txt = String(it.text || "").replace(/\s+/g, " ").trim();
    if (txt.length < 2) continue;
    if (/^(已解锁|未解锁|价格|品质|全部类型|材料|筛选|仓库数量|参考价格|税后价|中止|生产|一键补齐|剩余时间|请放入生产图纸)/.test(txt)) continue;
    if (/^[\d\s.,:%+\-*xX\/]+$/.test(txt)) continue;
    out.items.push(it);
  }

  out.items.sort(function (a, b) { return a.cy - b.cy; });
  return out;
}

/** 读取右侧详情面板当前选中物品的名称（读不到返回空字符串） */
function selectedDetailName() {
  if (!ocrMod.available()) return "";
  var list = ocrMod.items();
  var best = null;
  for (var i = 0; i < list.length; i++) {
    var it = list[i];
    if (it.x < S.W * 0.30 || it.cx > S.W * 0.62) continue;
    if (it.cy < S.H * 0.15 || it.cy > S.H * 0.25) continue;
    var txt = String(it.text || "").replace(/\s+/g, " ").trim();
    if (txt.length < 2) continue;
    if (/参考价格|仓库数量|已解锁|未解锁|全部类型|请放入/.test(txt)) continue;
    if (!best || it.cy < best.cy) best = it;
  }
  if (!best) return "";
  return String(best.text || "").replace(/\s*[*×x]\s*\d+\s*$/, "").trim();
}

/** 滑动左列制造列表：down=true 向下翻看后面的项；down=false 向上回翻 */
function swipeLeftList(down) {
  var x = Math.round(S.W * 0.17);
  var yTop = Math.round(S.H * 0.28);
  var yBot = Math.round(S.H * 0.80);
  try {
    if (down) swipe(x, yBot, x, yTop, 480);
    else swipe(x, yTop, x, yBot, 480);
  } catch (e) {
    util.log("滑动制造列表失败: " + e);
    return false;
  }
  sleep(900);
  ocrMod.clearCache();
  return true;
}

/**
 * 解析某个台子应制造的目标物品名：
 *   1) 账号单独配置 account.craftTargets[station] 优先
 *   2) 否则用全局配置 cfg().craft.targets[station]
 *   返回: "" = 默认列表第一项 | "__SKIP__" = 跳过此台 | 具体物品名
 */
function resolveTarget(station, account) {
  if (account && account.craftTargets && typeof account.craftTargets[station] === "string") {
    var av = String(account.craftTargets[station]).trim();
    if (av === DEFAULT_TARGET) return "";
    if (av) return av;
  }
  var c = cfg().craft || {};
  if (c.targets && typeof c.targets[station] === "string") {
    var gv = String(c.targets[station]).trim();
    if (gv === DEFAULT_TARGET) return "";
    return gv;
  }
  return "";
}

/** 在左列配方列表里选中第一项（进制造页时默认是没选中的） */
function selectFirstItem() {
  var info = leftListInfo(true);
  if (!info.items.length) return false;
  var best = info.items[0];
  util.clickBox(best);
  util.log("选中列表第一项「" + best.text + "」@(" + Math.round(best.cx) + "," + Math.round(best.cy) + ")");
  util.sleepHuman(1800);
  ocrMod.clearCache();
  return true;
}

/**
 * 在左列配方列表里查找并选中配置的目标物品（支持自动向下滚动）。
 * 返回 true 表示已成功点击选中目标物品。
 */
function selectTargetItem(station, targetName) {
  if (!targetName) return false;
  var curDetail = selectedDetailName();
  if (curDetail && craftCatalog.matchScore(curDetail, targetName) >= 2) {
    util.log("「" + station + "」当前已选中配置物品「" + curDetail + "」");
    return true;
  }

  var MAX_SCROLL = 14;
  var lastSig = "";
  var sameCount = 0;

  for (var step = 0; step <= MAX_SCROLL && S.running; step++) {
    var info = leftListInfo(true);
    var exact = null;
    var fuzzy = null;
    var sigParts = [];

    for (var i = 0; i < info.items.length; i++) {
      var it = info.items[i];
      sigParts.push(craftCatalog.normalizeName(it.text));
      var sc = craftCatalog.matchScore(it.text, targetName);
      if (sc >= 2 && !exact) exact = it;
      else if (sc === 1 && !fuzzy) fuzzy = it;
    }

    var hit = exact || fuzzy;
    if (hit) {
      util.clickBox(hit);
      util.log("「" + station + "」选中配置物品「" + hit.text + "」@(" +
        Math.round(hit.cx) + "," + Math.round(hit.cy) + ")");
      util.sleepHuman(1800);
      ocrMod.clearCache();
      return true;
    }

    var sig = sigParts.join("|");
    if (sig && sig === lastSig) {
      sameCount++;
      if (sameCount >= 2) break;
    } else {
      sameCount = 0;
      lastSig = sig;
    }

    if (info.hasLocked) break;
    if (step < MAX_SCROLL) {
      if (!swipeLeftList(true)) break;
    }
  }

  util.log("「" + station + "」在已解锁列表中未找到配置物品「" + targetName + "」");
  return false;
}

/** 扫描当前制造页左列所有「已解锁」的制造项名称 */
function scanStationCatalog(station) {
  var collected = [];
  var seen = {};
  var MAX_SCROLL = 18;
  var noNewStreak = 0;

  for (var step = 0; step <= MAX_SCROLL && S.running; step++) {
    var info = leftListInfo(true);
    var added = 0;
    for (var i = 0; i < info.items.length; i++) {
      var name = String(info.items[i].text || "").replace(/\s+/g, " ").trim();
      var key = craftCatalog.normalizeName(name);
      if (!key || seen[key]) continue;
      seen[key] = true;
      collected.push(name);
      added++;
    }

    if (added === 0) {
      noNewStreak++;
      if (noNewStreak >= 2) break;
    } else {
      noNewStreak = 0;
    }

    if (info.hasLocked) {
      util.log("「" + station + "」已扫到「未解锁」分界，停止继续下滑");
      break;
    }
    if (step < MAX_SCROLL) {
      if (!swipeLeftList(true)) break;
    }
  }

  return collected;
}

/** 右下角按钮位的绿色像素数：>=150 表示「一键补齐」或「生产」（可点），≈0 表示「中止」或空 */
function buttonGreen() {
  var img = util.capture();
  if (!img) return -1;
  return util.colorCount(img, BTN[0] * S.W, BTN[1] * S.H,
    0.11 * S.W, 0.05 * S.H, 2, "green");
}

/** 读当前页面的「剩余时间」并记录进度；返回秒数（0 = 没读到） */
function recordRemain(accKey, name, itemName) {
  var t = text();
  var m = String(t).match(/剩余时间[：:]\s*(\d{1,2}:\d{2}:\d{2})/);
  if (!m) return 0;
  var sec = craftState.parseHms(m[1]);
  if (sec > 0) {
    var item = itemName || selectedDetailName() || "";
    craftState.setStation(accKey, name, item, sec);
    craftState.clearRetry(accKey, name);   // 开工成功 → 清掉"失败重试"计数
  }
  return sec;
}

/**
 * 补产失败后的统一收尾：留证据 + 记 30 分钟后再试。
 *
 * 为什么要写 30 分钟：空闲台子在 craft-state 里是 finishAt=0，而 craftState.earliest()
 * 只统计 finishAt>0 的台子，所以"这个台子没造上"根本不会让账号变回"到点"，
 * 账号要等到别的台子（比如技术中心 8 小时）到点才会回来 —— 实测能拖 7 个多小时。
 * 写一个 30 分钟的 finishAt，等于给这个台子单独排了个"下次再看一眼"的闹钟。
 */
var RETRY_SEC = 30 * 60;

/**
 * 失败后只排一次"下次再看"的闹钟（用户要求：只重试一次）。
 *   第 1 次失败 → 30 分钟（缺钱则 2 小时）后再试一次
 *   重试仍失败 → 清掉标记、不再排期，等该账号正常到点
 */
function scheduleRetry(name, accKey, poor) {
  if (!accKey) return;
  if (craftState.getRetry(accKey, name) >= 1) {
    craftState.clearRetry(accKey, name);
    craftState.setStation(accKey, name, "", 0);
    util.log("「" + name + "」已重试过 1 次仍失败 → 不再排期（等该账号正常到点）");
    return;
  }
  craftState.bumpRetry(accKey, name);
  var sec = poor ? 2 * 60 * 60 : RETRY_SEC;
  craftState.setStation(accKey, name, "", sec);
  util.log("「" + name + "」" + Math.round(sec / 60) + " 分钟后重试（仅一次）");
}

function accDisplayName(account, accKey) {
  if (account) {
    var n = account.name ? String(account.name).trim() : "";
    var u = account.uin ? String(account.uin).trim() : "";
    if (n && u && u !== "default") return n + " (" + u + ")";
    if (n) return n;
    if (u) return u;
  }
  return accKey || "";
}

function buyFail(name, accKey, pageText, account, itemName) {
  var t = String(pageText || "");
  // 购买失败最常见的两种：哈夫币不足 / 页面提示购买失败
  var poor = /(哈夫币|余额|资金)[^\n]{0,6}(不足|不够)|无法购买|购买失败|材料不足/.test(t);
  var reason = poor ? "哈夫币不足 / 购买失败" : "补产未成功（原因未识别，请看截图）";
  util.log("「" + name + "」补产失败" + (poor ? "：哈夫币不足 / 购买失败" : "（原因未识别，看截图）"));
  try {
    var img = util.capture();
    if (img) util.saveShot(img, "craft-buyfail-" + name + "-" + Date.now(), "fail");
  } catch (e0) { /* ignore */ }
  scheduleRetry(name, accKey, poor);
  try { notify.notifyCraftFail(accDisplayName(account, accKey), name, itemName || "", reason); } catch (eN) { /* ignore */ }
}

/**
 * 在制造页补产。
 * 判定不靠 OCR 读按钮文字（会把「一键补齐」读成「键补齐」），而是：
 *   按钮位是绿的  → 一键补齐 / 生产，可点
 *   按钮位不绿    → 中止（正在生产）或页面没就绪
 * 返回 true 表示已经开工。
 */
function craftHere(name, accKey, account) {
  var accLabel = accDisplayName(account, accKey);
  var target = resolveTarget(name, account);
  if (target === craftCatalog.SKIP_VALUE) {
    util.log("「" + name + "」已配置跳过补产，不生产");
    return false;
  }

  var t = text();

  // 必须先确认真的在制造页（总览页也有绿色按钮，点错了会进 3D 房间）
  if (!RE.stationPage.test(t)) {
    util.log("「" + name + "」不在制造页，跳过补产");
    return false;
  }

  if (/剩余时间/.test(t)) {
    var left = String(t).match(/剩余时间[：:]\s*(\d{1,2}:\d{2}:\d{2})/);
    var sec0 = left ? craftState.parseHms(left[1]) : 0;
    if (sec0 > 0 && accKey) {
      craftState.setStation(accKey, name, selectedDetailName(), sec0);
      craftState.clearRetry(accKey, name);
    }
    util.log("「" + name + "」正在生产（" + (left ? left[1] : "?") + "），跳过补产");
    return false;
  }

  // 如果配置了指定物品 → 先在左列找到并选中它（不能直接盲点第一项）
  if (target) {
    util.log("「" + name + "」按配置查找目标物品「" + target + "」");
    if (!selectTargetItem(name, target)) {
      try {
        var imgNf = util.capture();
        if (imgNf) util.saveShot(imgNf, "craft-notfound-" + name + "-" + Date.now(), "fail");
      } catch (eNf) { /* ignore */ }
      try { notify.notifyCraftFail(accLabel, name, target, "未在已解锁制造列表中找到该物品"); } catch (eN0) { /* ignore */ }
      return false;
    }
    sleep(600);
  }

  var g = buttonGreen();

  // 未指定物品且没选中配方时右侧空白、按钮位不绿 → 先选列表第一项
  if (!target && g >= 0 && g < 150) {
    var c0 = cfg().craft || {};
    if (c0.selectFirstItem !== false && selectFirstItem()) {
      sleep(900);
      g = buttonGreen();
    }
  }

  if (g >= 0 && g < 150) {
    util.log("「" + name + "」按钮位不是绿色（可能已在生产/页面未就绪），跳过补产");
    try {
      var img0 = util.capture();
      if (img0) util.saveShot(img0, "craft-nobtn-" + name + "-" + Date.now(), "fail");
    } catch (e0) { /* ignore */ }
    // 没读到「剩余时间」说明这台是空闲的，同样按"只重试一次"排期，别让它空一整天
    scheduleRetry(name, accKey, false);
    try { notify.notifyCraftFail(accLabel, name, target || selectedDetailName() || "", "按钮位未就绪（可能已在生产或界面异常）"); } catch (eN1) { /* ignore */ }
    return false;
  }

  var chosenItem = target || selectedDetailName() || "";

  var btnText = "";
  var b = actionButton();
  if (b) btnText = "（OCR: " + b.text + "）";

  util.log("「" + name + "」点按钮位" + btnText + (chosenItem ? " [" + chosenItem + "]" : ""));
  util.clickPoint(BTN[0], BTN[1], 14);
  util.sleepHuman(2400);
  ocrMod.clearCache();

  var t2 = text();

  if (/剩余时间/.test(t2)) {
    var s1 = recordRemain(accKey, name, chosenItem);
    util.log("「" + name + "」已开始生产" + (chosenItem ? "「" + chosenItem + "」" : "") + (s1 ? "（剩余 " + Math.round(s1 / 60) + " 分钟）" : ""));
    try { notify.notifyCraftSuccess(accLabel, name, chosenItem, s1); } catch (eN2) { /* ignore */ }
    return true;
  }

  if (/清单|合计|总价|单价|补齐/.test(t2)) {
    var amt = String(t2).match(/(\d{1,3}(?:,\d{3})+|\d{4,})/);
    util.log("「" + name + "」弹出补齐清单" + (amt ? "（合计 " + amt[1] + "）" : "") + " → 确认购买");
    util.clickPoint(BUY_CONFIRM[0], BUY_CONFIRM[1], 12);
    util.sleepHuman(2800);
    ocrMod.clearCache();

    // 购买时若遇到材料涨价，会弹出「价格变动提醒」二次确认框，自动再确认购买（最多 2 次）
    for (var pv = 1; pv <= 2 && S.running && !S.securityTripped; pv++) {
      var tPv = text();
      if (!/价格变动提醒|价格有变动|请确认是否购买/.test(tPv)) break;
      var pct = String(tPv).match(/\([+-]?\d+%\)/);
      util.log("「" + name + "」弹出「价格变动提醒」" + (pct ? pct[0] : "") + "（第 " + pv + " 次）→ 确认按新价购买");
      util.clickPoint(BUY_CONFIRM[0], BUY_CONFIRM[1], 12);
      util.sleepHuman(2800);
      ocrMod.clearCache();
    }
    if (S.securityTripped) return false;

    if (/剩余时间/.test(text())) {
      var s2 = recordRemain(accKey, name, chosenItem);
      util.log("「" + name + "」已开始生产" + (chosenItem ? "「" + chosenItem + "」" : "") + (s2 ? "（剩余 " + Math.round(s2 / 60) + " 分钟）" : ""));
      try { notify.notifyCraftSuccess(accLabel, name, chosenItem, s2); } catch (eN3) { /* ignore */ }
      return true;
    }

    var g2 = buttonGreen();
    if (g2 >= 150) {
      util.log("「" + name + "」材料已补齐 → 再点一次开始生产");
      util.clickPoint(BTN[0], BTN[1], 14);
      util.sleepHuman(2400);
      ocrMod.clearCache();
      if (/剩余时间/.test(text())) {
        var s3 = recordRemain(accKey, name, chosenItem);
        util.log("「" + name + "」已开始生产" + (chosenItem ? "「" + chosenItem + "」" : "") + (s3 ? "（剩余 " + Math.round(s3 / 60) + " 分钟）" : ""));
        try { notify.notifyCraftSuccess(accLabel, name, chosenItem, s3); } catch (eN4) { /* ignore */ }
        return true;
      }
    }
    buyFail(name, accKey, text(), account, chosenItem);
    return false;
  }

  util.log("「" + name + "」点了按钮，既没开始生产也没弹清单");
  buyFail(name, accKey, text(), account, chosenItem);
  return false;
}

/** 秒 → HH:MM:SS */
function hms(sec) {
  var s = Math.max(0, Math.round(sec));
  var h = Math.floor(s / 3600);
  var m = Math.floor((s % 3600) / 60);
  var ss = s % 60;
  function p2(n) { return n < 10 ? "0" + n : "" + n; }
  return p2(h) + ":" + p2(m) + ":" + p2(ss);
}

/**
 * 一次 OCR 读总览卡片上的 4 个剩余时间（已实测与台内「剩余时间」一致）。
 * 返回 { 技术中心: 秒, 工作台: 秒, ... }，读不到的台子不出现。
 */
function overviewTimes() {
  var out = {};
  if (!ocrMod.available()) return out;
  var list = ocrMod.items();
  var i, j;

  for (i = 0; i < STATIONS.length; i++) {
    var name = STATIONS[i];
    var hdr = null;
    for (j = 0; j < list.length; j++) {
      if (list[j].text === name) { hdr = list[j]; break; }
    }
    if (!hdr) continue;

    for (j = 0; j < list.length; j++) {
      var it = list[j];
      if (!/^\d{1,2}:\d{2}:\d{2}$/.test(it.text)) continue;
      if (Math.abs(it.cx - hdr.cx) > 250) continue;
      var dy = it.cy - hdr.cy;
      if (dy < 140 || dy > 340) continue;
      out[name] = craftState.parseHms(it.text);
      break;
    }
  }
  return out;
}

/** 逐个台子：收取 + 补产。返回收取件数 */
/** 单个台子的进入 → 收取 → 补产 → 退回总览；返回 { got, crafted, remainSec } */
function processStation(name, accKey, account) {
  var res = { got: 0, crafted: 0, remainSec: 0 };
  var hdr = findText(new RegExp(name));
  if (!hdr) {
    util.log("总览里找不到「" + name + "」，跳过");
    return res;
  }

  util.log("检查「" + name + "」");
  util.clickAt(hdr.cx, hdr.cy + 170, 18);
  util.sleepHuman(2600);
  ocrMod.clearCache();

  var t = text();

  // 不管这个账号允不允许补产，都记录一次进度，定时筛选才有依据
  if (RE.stationPage.test(t)) {
    var rm = String(t).match(/剩余时间[：:]\s*(\d{1,2}:\d{2}:\d{2})/);
    if (rm) {
      res.remainSec = craftState.parseHms(rm[1]);
      if (accKey) {
        craftState.setStation(accKey, name, selectedDetailName(), res.remainSec);
        craftState.clearRetry(accKey, name);
      }
    } else if (accKey) {
      craftState.setStation(accKey, name, "", 0);
    }
  }

  if (RE.reward.test(t)) {
    util.log("「" + name + "」有成品 → 点空白收取");
    tapBlank();
    res.got++;
    util.sleepHuman(2000);
    ocrMod.clearCache();
    t = text();
  } else {
    var coll = findText(RE.collect);
    if (coll) {
      util.log("「" + name + "」有「" + coll.text + "」→ 点击收取");
      util.clickBox(coll);
      res.got++;
      util.sleepHuman(2000);
      ocrMod.clearCache();
      var okBtn = findText(/^\s*(确定|确认)\s*$/);
      if (okBtn) {
        util.clickBox(okBtn);
        util.sleepHuman(1500);
        ocrMod.clearCache();
      }
      t = text();
    }
  }

  // 收取后可能已回到总览 → 重新点进制造页准备补产（动画未结束时首击易被吞，最多尝试 3 次）
  for (var reopen = 1; reopen <= 3 && !RE.stationPage.test(t) && isOverview() && S.running; reopen++) {
    util.log(reopen === 1
      ? ("收取后回到总览 → 重新打开「" + name + "」")
      : ("「" + name + "」仍在总览页 → 补点重试（第 " + reopen + " 次）"));
    ocrMod.clearCache();
    var hdr2 = findText(new RegExp(name)) || hdr;
    if (!hdr2) break;
    util.clickAt(hdr2.cx, hdr2.cy + 170, 18);
    util.sleepHuman(2500);
    ocrMod.clearCache();
    t = text();
  }

  if (RE.stationPage.test(t)) {
    if (craftAllowed(account)) {
      if (craftHere(name, accKey, account)) res.crafted++;
    } else {
      util.log("「" + name + "」制造页（本账号未开启补产）");
    }
  } else {
    util.log("「" + name + "」状态不明: " + String(t).replace(/\n/g, " | ").slice(0, 200));
    var btn0 = actionButton();
    util.log("   动作按钮: " + (btn0 ? ("「" + btn0.text + "」@(" + Math.round(btn0.cx) + "," + Math.round(btn0.cy) + ")") : "没找到"));
  }

  if (!isOverview()) {
    try { back(); } catch (e2) { /* ignore */ }
    util.sleepHuman(1600);
    ocrMod.clearCache();
  }
  return res;
}

/** 逐个台子：收取 + 补产（对即将完成的台子支持收完其他台后原地等完顺手收掉）。返回收取件数 */
function collectStations(account) {
  var got = 0;
  var crafted = 0;
  var accKey = (account && (account.uin || account.name)) || "";
  var waitNearSec = (cfg().session && typeof cfg().session.waitNearDoneSec === "number")
    ? Math.max(0, cfg().session.waitNearDoneSec) : 180;
  var nearDone = [];

  // 先读一次总览卡片，能读到的台子就不用点进去了
  var times = overviewTimes();
  var names = [];
  for (var k in times) {
    if (times.hasOwnProperty(k)) names.push(k + " " + Math.floor(times[k] / 3600) + "h" + Math.floor(times[k] % 3600 / 60) + "m");
  }
  if (names.length) util.log("总览卡片读到: " + names.join(" / "));

  for (var i = 0; i < STATIONS.length && S.running && !S.securityTripped; i++) {
    var name = STATIONS[i];
    if (!isOverview()) {
      util.log("不在总览页，退回重进");
      if (!backToLobby() || !enterOverview()) break;
      times = overviewTimes();
    }

    // 总览已经读到还在生产：超过等待阈值直接跳过；在等待阈值内先记下，收完其他台再原地等完
    if (times[name] && times[name] > 0) {
      if (accKey) {
        craftState.setStation(accKey, name, "", times[name]);
        craftState.clearRetry(accKey, name);
      }
      if (waitNearSec > 0 && times[name] <= waitNearSec) {
        util.log("「" + name + "」还剩 " + hms(times[name]) + "（≤ " + waitNearSec + "s），先处理其他台再原地等完收取");
        nearDone.push({ name: name, readyAt: Date.now() + times[name] * 1000 });
        continue;
      }
      if (times[name] > 120) {
        util.log("「" + name + "」还剩 " + hms(times[name]) + "（总览读到），跳过");
        continue;
      }
    }

    var r = processStation(name, accKey, account);
    got += r.got;
    crafted += r.crafted;
    if (r.remainSec > 0 && waitNearSec > 0 && r.remainSec <= waitNearSec) {
      util.log("「" + name + "」只剩 " + hms(r.remainSec) + "（≤ " + waitNearSec + "s），稍后原地等完补收");
      nearDone.push({ name: name, readyAt: Date.now() + r.remainSec * 1000 });
    }
  }

  // 二次兜底：收完其他台子后，把只差 1~3 分钟的台子原地等完顺手收掉并补产
  if (nearDone.length && S.running && !S.securityTripped) {
    nearDone.sort(function (a, b) { return a.readyAt - b.readyAt; });
    for (var j = 0; j < nearDone.length && S.running && !S.securityTripped; j++) {
      var nd = nearDone[j];
      var waitMs = nd.readyAt - Date.now() + 4500;
      if (waitMs > (waitNearSec + 20) * 1000) continue;
      if (waitMs > 0) {
        util.log("原地等待「" + nd.name + "」制造完成（约 " + Math.ceil(waitMs / 1000) + " 秒）…");
        var waitEnd = Date.now() + waitMs;
        while (Date.now() < waitEnd && S.running && !S.securityTripped) {
          sleep(Math.min(waitEnd - Date.now(), 2000));
        }
      }
      if (!S.running || S.securityTripped) break;
      if (!isOverview()) {
        if (!backToLobby() || !enterOverview()) break;
      }
      ocrMod.clearCache();
      var r2 = processStation(nd.name, accKey, account);
      got += r2.got;
      crafted += r2.crafted;
    }
  }

  util.log("本轮：收取 " + got + " 件，补产 " + crafted + " 台");
  return got;
}

/** 主流程：大厅 → 特勤处 → 收 + 补产 → 回大厅 */
function run(account) {
  util.log("== 特勤处: 收取 / 补产 ==");
  if (!enterOverview()) {
    util.log("进不了特勤处总览，跳过本次特勤处");
    return false;
  }

  collectStations(account);

  if (!backToLobby()) {
    util.log("从特勤处回大厅失败");
    return false;
  }
  util.log("已回到大厅");
  return true;
}

/**
 * 读取游戏中 4 个制造台的已解锁制造列表，并保存到 craft-catalog.json。
 * 返回 { ok: boolean, total: number, stations: {...}, reason?: string }
 */
function scanCatalog() {
  util.log("== 特勤处: 读取游戏制造列表 ==");
  if (!ocrMod.available()) {
    util.log("OCR 不可用，无法读取制造列表");
    return { ok: false, total: 0, stations: {}, reason: "OCR 不可用" };
  }
  if (!enterOverview()) {
    util.log("进不了特勤处总览，无法读取制造列表");
    return { ok: false, total: 0, stations: {}, reason: "进不了特勤处总览" };
  }

  var result = {};
  var total = 0;

  for (var i = 0; i < STATIONS.length && S.running; i++) {
    var name = STATIONS[i];
    if (!isOverview()) {
      util.log("不在特勤处总览，尝试返回");
      for (var b = 0; b < 3 && !isOverview() && S.running; b++) {
        try { back(); } catch (eB) { /* ignore */ }
        sleep(1500);
        ocrMod.clearCache();
      }
      if (!isOverview() && (!backToLobby() || !enterOverview())) break;
    }

    var hdr = findText(new RegExp(name));
    if (!hdr) {
      util.log("总览里找不到「" + name + "」，跳过扫描");
      continue;
    }

    util.log("扫描「" + name + "」制造列表…");
    util.clickAt(hdr.cx, hdr.cy + 170);
    sleep(2400);
    ocrMod.clearCache();

    var t = text();
    if (RE.reward.test(t)) {
      util.log("「" + name + "」有成品弹窗 → 先点空白关闭再重进");
      tapBlank();
      sleep(1800);
      ocrMod.clearCache();
      t = text();
      if (!RE.stationPage.test(t) && isOverview()) {
        var hdr2 = findText(new RegExp(name));
        if (hdr2) {
          util.clickAt(hdr2.cx, hdr2.cy + 170);
          sleep(2400);
          ocrMod.clearCache();
          t = text();
        }
      }
    }

    if (RE.stationPage.test(t)) {
      var items = scanStationCatalog(name);
      result[name] = items;
      total += items.length;
      craftCatalog.setStationItems(name, items);
      util.log("「" + name + "」读取完成: " + items.length + " 项" +
        (items.length ? "（前几项: " + items.slice(0, 4).join(" / ") + "）" : ""));
    } else {
      util.log("「" + name + "」未进入制造页，跳过扫描");
    }

    if (!isOverview()) {
      try { back(); } catch (e2) { /* ignore */ }
      sleep(1600);
      ocrMod.clearCache();
    }
  }

  backToLobby();
  util.log("== 制造列表读取完成：共 " + total + " 项 → " + craftCatalog.path() + " ==");
  return { ok: total > 0, total: total, stations: result };
}

module.exports = {
  run: run,
  collectStations: collectStations,
  enterOverview: enterOverview,
  backToLobby: backToLobby,
  craftHere: craftHere,
  scanCatalog: scanCatalog,
  resolveTarget: resolveTarget
};
