/**
 * 洲小工具 Lite · 单账号完整流程
 * ------------------------------------------------------------------
 * 流程：检查制造到点状态 → 拉起已登录的游戏 → 进烽火地带大厅 → 特勤处收取与补产
 * 说明：单账号版不做 QQ 登录与切号，请先手动登录游戏并保持登录态；
 *       空闲时由常驻调度按配置退出游戏省电。
 */
var util = require("../lib/util.js");
var ui = require("../lib/ui.js");
var ocrMod = require("../lib/ocr.js");
var game = require("../lib/game.js");
var craftState = require("../lib/craftState.js");
var specialOps = require("./specialOps.js");
var S = require("../lib/state.js").S;

var RE = {
  goPlay: /前往游玩/,
  modePage: /前往游玩|烽火地带|全面战场|黑潮爆破/,
  overview: /进入特勤处|升级制造/,
  lobbyStrict: /行前备战/,
  exitAsk: /确定退出登录|是否退出游戏|退出登录|退出游戏/,
  cancelBtn: /^\s*取消\s*$/,
  recoverBtn: /^\s*(返回备战|返回大厅|重新连接|重连|知道了|我知道了)\s*$/
};

function cfg() { return S.cfg; }
function pool() { return ui.pool(); }

function singleAccount() {
  var key = (cfg() && cfg().singleKey) || "default";
  return { name: "当前账号", uin: key };
}

function tapNear(re, fx, fy, maxDist) {
  if (!ocrMod.available()) return false;
  var px = fx * S.W;
  var py = fy * S.H;
  var list = ocrMod.items();
  var best = null;
  var bestD = 1e9;
  for (var i = 0; i < list.length; i++) {
    if (!re.test(list[i].text)) continue;
    var d = Math.abs(list[i].cx - px) + Math.abs(list[i].cy - py);
    if (d < bestD) {
      bestD = d;
      best = list[i];
    }
  }
  if (!best || bestD > (maxDist || 400)) return false;
  util.clickBox(best);
  util.log("OCR 点「" + best.text + "」@(" + Math.round(best.cx) + "," + Math.round(best.cy) + ")");
  return true;
}

function dump(tag) {
  util.log("---- 现场文字 (" + tag + ") ----");
  var t = pool();
  var arr = t.split("\n");
  var n = 0;
  for (var i = 0; i < arr.length && n < 20; i++) {
    var s = String(arr[i]).replace(/\s+/g, " ").trim();
    if (!s) continue;
    util.log("  " + s);
    n++;
  }
  if (!n) util.log("  (这一屏什么都没读到)");
  var img = util.capture();
  if (img) {
    var p = util.saveShot(img, tag + "-" + Date.now());
    if (p) util.log("截图: " + p);
  }
}

function tryDismissPopup(img) {
  if (!img || !cfg().ui.dismissPopup) return false;
  var p = cfg().points;
  // 大厅右下角绿色「行前备战」按钮清晰可见 → 当前没有被全屏弹窗遮挡，绝不误点右上角
  if (util.colorCount(img, 0.885 * S.W, 0.915 * S.H,
    0.09 * S.W, 0.03 * S.H, 2, "green") >= 60) return false;
  var lum = util.meanLum(img, 48);
  if (lum < 0 || lum > cfg().ui.popupDarkMean) return false;

  var wc = util.colorCount(img,
    p.popupClose[0] * S.W, p.popupClose[1] * S.H,
    0.016 * S.W, 0.030 * S.H, 1, "white");
  if (wc < 100) return false;

  util.log("检测到全屏弹窗（亮度 " + Math.round(lum) + "）→ 点掉它");
  util.clickPoint(p.popupClose[0], p.popupClose[1], 5);
  util.sleepHuman(1500);
  return true;
}

/** 首次/新号点「前往游玩」后可能弹出「烽火地带」模式介绍弹窗，需再点中间的「进入游戏」 */
function tryEnterGamePopup() {
  if (!ocrMod.available()) return false;
  var list = ocrMod.items();
  for (var i = 0; i < list.length; i++) {
    var it = list[i];
    if (!/^\s*进入游戏\s*$/.test(it.text)) continue;
    if (it.cx < S.W * 0.25 || it.cx > S.W * 0.75) continue;
    if (it.cy < S.H * 0.45 || it.cy > S.H * 0.90) continue;
    util.log("检测到模式介绍弹窗 → 点「进入游戏」@(" + Math.round(it.cx) + "," + Math.round(it.cy) + ")");
    util.clickBox(it);
    util.sleepHuman(2200);
    ocrMod.clearCache();
    return true;
  }
  return false;
}

function dismissCongrats() {
  if (!ocrMod.available()) return false;
  var t = pool();
  if (t.indexOf("点击空白跳过") < 0 && t.indexOf("获得奖励") < 0) return false;
  var hit = null;
  var list = ocrMod.items();
  for (var i = 0; i < list.length; i++) {
    if (/点击空白跳过/.test(list[i].text)) { hit = list[i]; break; }
  }
  if (hit) util.clickBox(hit);
  else util.clickAt(S.W * 0.5, S.H * 0.93, 24);
  util.log("关掉「获得奖励」弹窗");
  util.sleepHuman(1200);
  return true;
}

function tryCornerX() {
  var img = util.capture();
  if (!img) return false;
  var p = cfg().points;
  var wc = util.colorCount(img, p.popupClose[0] * S.W, p.popupClose[1] * S.H,
    0.018 * S.W, 0.026 * S.H, 1, "white");
  if (wc < 40) return false;
  util.log("疑似活动横幅（右上角白点 " + wc + "）→ 点掉它");
  util.clickPoint(p.popupClose[0], p.popupClose[1], 4);
  sleep(1600);
  return true;
}

function waitModePage(ms) {
  var end = Date.now() + ms;
  var p = cfg().points;
  var lastDismiss = 0;
  var startedAt = Date.now();
  var lastX = 0;
  while (Date.now() < end && S.running) {
    if (dismissCongrats()) continue;
    if (Date.now() - startedAt > 15000 && Date.now() - lastX > 5000) {
      if (tryCornerX()) { lastX = Date.now(); continue; }
    }
    var img = util.capture();
    if (img) {
      if (util.colorCount(img, p.goPlay[0] * S.W, p.goPlay[1] * S.H,
        0.09 * S.W, 0.028 * S.H, 2, "green") >= 60) return "green";
      if (Date.now() - lastDismiss > 5000 && tryDismissPopup(img)) {
        lastDismiss = Date.now();
        continue;
      }
    }
    if (ocrMod.available() && RE.modePage.test(pool())) return "text";
    sleep(900);
  }
  return "";
}

function waitLobby(ms) {
  var end = Date.now() + ms;
  var lastDismiss = 0;
  var lastEnterPopup = 0;
  var startedAt = Date.now();
  var lastX = 0;
  while (Date.now() < end && S.running) {
    if (dismissCongrats()) continue;
    if (Date.now() - lastEnterPopup > 4000 && tryEnterGamePopup()) {
      lastEnterPopup = Date.now();
      continue;
    }
    if (Date.now() - startedAt > 15000 && Date.now() - lastX > 5000) {
      if (tryCornerX()) { lastX = Date.now(); continue; }
    }
    var img = util.capture();
    if (img) {
      if (util.colorCount(img, 0.885 * S.W, 0.915 * S.H,
        0.09 * S.W, 0.03 * S.H, 2, "green") >= 60) return "green";
      if (Date.now() - lastDismiss > 5000 && tryDismissPopup(img)) {
        lastDismiss = Date.now();
        continue;
      }
    }
    if (ocrMod.available() && isLobbyText(pool())) return "text";
    sleep(900);
  }
  return "";
}

function isLobbyText(t) {
  var s = String(t || "");
  if (!s) return false;
  if (RE.overview.test(s)) return false;
  if (RE.lobbyStrict.test(s)) return true;
  if (/特勤处/.test(s) && /仓库|交易行|部门|改枪台/.test(s)) return true;
  return false;
}

function inOverviewQuick() {
  return ocrMod.available() && RE.overview.test(pool());
}

function inLobbyQuick() {
  var img = util.capture();
  if (img && util.colorCount(img, 0.885 * S.W, 0.915 * S.H,
    0.09 * S.W, 0.03 * S.H, 2, "green") >= 60) return true;
  if (ocrMod.available() && isLobbyText(pool())) return true;
  return false;
}

function inModeQuick() {
  var p = cfg().points;
  var img = util.capture();
  if (img && util.colorCount(img, p.goPlay[0] * S.W, p.goPlay[1] * S.H,
    0.09 * S.W, 0.028 * S.H, 2, "green") >= 60) return true;
  if (ocrMod.available()) {
    var t = pool();
    if (RE.goPlay.test(t) || (RE.modePage.test(t) && /进入游戏/.test(t))) return true;
  }
  return false;
}

/** 误触弹出「退出登录/退出游戏」确认框时立刻点取消，防止把账号/游戏退掉 */
function dismissExitConfirm() {
  if (!ocrMod.available()) return false;
  var t = pool();
  if (!RE.exitAsk.test(t)) return false;
  var list = ocrMod.items();
  var hit = null;
  for (var i = 0; i < list.length; i++) {
    if (RE.cancelBtn.test(list[i].text)) { hit = list[i]; break; }
  }
  if (hit) {
    util.clickBox(hit);
  } else {
    util.clickPoint(0.402, 0.677, 8);
  }
  util.log("检测到退出确认框 → 点「取消」保持登录态");
  util.sleepHuman(1200);
  ocrMod.clearCache();
  return true;
}

/** 点击常见恢复/返回按钮（如 3D 房间里的「返回备战」、断线「重新连接」、提示框「知道了」） */
function tapRecoverButton() {
  if (!ocrMod.available()) return false;
  var list = ocrMod.items();
  for (var i = 0; i < list.length; i++) {
    var it = list[i];
    if (!RE.recoverBtn.test(it.text)) continue;
    util.log("检测到恢复按钮 → 点「" + it.text + "」@(" + Math.round(it.cx) + "," + Math.round(it.cy) + ")");
    util.clickBox(it);
    util.sleepHuman(1800);
    ocrMod.clearCache();
    return true;
  }
  return false;
}

/**
 * 智能归位：当前游戏停在仓库/交易行/活动页/3D房间/二级弹窗等任意界面时，
 * 渐进式清弹窗 + 安全返回，直到回到大厅、特勤处总览或模式选择页。
 * 返回: "overview" | "lobby" | "mode" | "login" | ""
 */
function recoverToReady(maxSteps) {
  var limit = maxSteps || 6;
  for (var step = 0; step <= limit && S.running && !S.securityTripped; step++) {
    if (S.pkg && !game.foreground(S.pkg)) {
      util.log("归位过程中游戏不在前台 → 重新拉起游戏");
      game.launch(S.pkg);
      game.waitForeground(S.pkg, 15000);
      util.sleepHuman(1800);
      ocrMod.clearCache();
    }

    if (ui.loginAnchorVisible(true) === true) return "login";
    if (inOverviewQuick()) return "overview";
    if (inLobbyQuick()) return "lobby";
    if (inModeQuick()) return "mode";
    if (step === limit) break;

    if (dismissExitConfirm()) continue;
    if (dismissCongrats()) continue;
    if (tryEnterGamePopup()) continue;
    if (tapRecoverButton()) continue;
    if (tryDismissPopup(util.capture()) || tryCornerX()) {
      ocrMod.clearCache();
      continue;
    }

    util.log("当前不在大厅/模式页（第 " + (step + 1) + "/" + limit + " 步）→ 按返回键尝试归位");
    try { back(); } catch (eB) { /* ignore */ }
    util.sleepHuman(1700);
    ocrMod.clearCache();
    dismissExitConfirm();
  }
  return "";
}

/** 拉起已登录的游戏并等待进入前台（不做 QQ 授权登录） */
function launchGame() {
  util.log("== 启动 " + cfg().game.label + " ==");
  S.pkg = game.resolve();

  var launched = false;
  if (!S.pkg) {
    var guess = (cfg().game.packages && cfg().game.packages[0]) || "";
    if (guess && game.launchExplicit(guess)) {
      S.pkg = guess;
      launched = true;
    } else {
      util.log("未解析到游戏包名，请检查 config.game.packages");
      return false;
    }
  }

  util.log("游戏包名: " + S.pkg);
  if (!game.foreground(S.pkg) && !launched) {
    if (!game.launch(S.pkg)) return false;
    util.log("已发送启动命令，等待游戏进入前台...");
  }
  if (!game.waitForeground(S.pkg, cfg().timing.launchMs)) {
    util.log("等待游戏进入前台超时");
    return false;
  }
  util.log("游戏已在前台");
  util.sleepRand(2000, 3500);

  if (ui.loginAnchorVisible(true) === true) {
    util.log("检测到游戏停在登录页，请先手动登录游戏后再运行");
    util.toastMsg("请先手动登录游戏后再运行");
    return false;
  }
  return true;
}

function enterLobby() {
  var where = recoverToReady(6);
  if (S.securityTripped) return false;
  if (where === "overview") {
    util.log("当前已在特勤处总览，直接进入收产");
    return true;
  }
  if (where === "lobby") {
    util.log("当前已在行前备战大厅");
    return true;
  }
  if (where === "login") {
    util.log("检测到游戏停在登录页，请先手动登录游戏后再运行");
    util.toastMsg("请先手动登录游戏后再运行");
    return false;
  }

  util.log("== 选择烽火地带 / 前往游玩 ==");
  var p = cfg().points;
  var how = (where === "mode") ? "ready" : waitModePage(25000);
  if (!how) {
    if (inOverviewQuick() || inLobbyQuick()) return true;
    dump("mode-page-missing");
    return false;
  }
  util.log("模式页确认: " + (how === "green" ? "绿色条" : (how === "ready" ? "已归位" : "OCR 文字")));

  if (!tryEnterGamePopup()) {
    var hit = false;
    if (ocrMod.available()) hit = !!tapNear(RE.goPlay, p.goPlay[0], p.goPlay[1], 500);
    if (!hit) {
      util.log("按坐标点「前往游玩」");
      util.clickPoint(p.goPlay[0], p.goPlay[1], 6);
    }
  }

  util.log("等待进入大厅...");
  var how2 = waitLobby(cfg().session.lobbyMs);
  if (!how2 && S.running) {
    if (!tryEnterGamePopup()) {
      util.log("第一次没进大厅，补点一次「前往游玩」再等 " +
        Math.round(cfg().session.retryLobbyMs / 1000) + "s");
      util.clickPoint(p.goPlay[0], p.goPlay[1], 6);
    }
    how2 = waitLobby(cfg().session.retryLobbyMs);
  }

  if (!how2) {
    dump("lobby-missing");
    return false;
  }
  util.log("已进入大厅（" + (how2 === "green" ? "绿色按钮" : "OCR 文字") + "）");
  sleep(2000);
  for (var di = 0; di < 2 && S.running; di++) {
    if (!tryDismissPopup(util.capture())) break;
  }
  return true;
}

function run() {
  var acc = singleAccount();
  var key = acc.uin;

  // 智能到点筛选（手动强制运行时跳过）
  if (S.forceRun) {
    util.log("手动强制运行 → 跳过到点时间筛选");
    S.forceRun = false;
  } else if (cfg().session.smartFilter) {
    var desc = craftState.describe(key);
    util.log("单账号制造进度: " + desc);
    var due = craftState.dueAccounts([acc], cfg().session.dueMarginSec || 60);
    if (!due.length) {
      util.log("制造台尚未到点 → 本轮跳过，等待下次唤醒");
      return true;
    }
  }

  util.log("== 洲小工具 Lite · 单账号收产流程开始 ==");
  util.log("OCR 状态: " + ocrMod.summary());

  if (!S.pkg) {
    S.pkg = game.resolve() || (cfg().game.packages && cfg().game.packages[0]) || "";
  }
  util.log("游戏包名: " + (S.pkg || "(未解析)"));

  S.currentAccountLabel = acc.name || "当前账号";
  if (!launchGame()) {
    util.log("启动游戏失败或游戏未登录，本轮中止");
    return false;
  }
  if (S.securityTripped) return false;

  if (!enterLobby()) {
    if (S.securityTripped) return false;
    util.log("进入大厅失败，本轮中止");
    return false;
  }
  if (S.securityTripped) return false;

  if (cfg().session.collectSpecialOps) {
    try {
      if (!specialOps.run(acc)) {
        if (S.securityTripped) return false;
        util.log("特勤处流程未完整结束");
        return false;
      }
    } catch (eSp) {
      util.log("特勤处异常: " + eSp);
      return false;
    }
  }
  if (S.securityTripped) return false;

  util.log("== 单账号收产流程完成 ==");
  return true;
}

/** 一键读取游戏中 4 个制造台的已解锁制造列表 */
function scanCraft() {
  util.log("== 洲小工具 Lite · 读取游戏制造列表 ==");
  if (!ocrMod.available()) {
    util.log("OCR 不可用，无法读取制造列表");
    util.toastMsg("OCR 不可用，无法读取制造列表");
    return false;
  }

  if (!S.pkg) {
    S.pkg = game.resolve() || (cfg().game.packages && cfg().game.packages[0]) || "";
  }

  var ready = false;
  if (S.pkg && game.foreground(S.pkg)) {
    var t0 = String(pool() || "");
    if (/进入特勤处|升级制造|行前备战|特勤处/.test(t0)) {
      ready = true;
    } else if (/前往游玩|烽火地带/.test(t0)) {
      ready = enterLobby();
    }
  }

  if (!ready) {
    if (!launchGame()) {
      util.log("启动游戏失败或游戏未登录，无法读取制造列表");
      util.toastMsg("请先手动登录游戏后再读取制造列表");
      return false;
    }
    var t1 = String(pool() || "");
    if (!/进入特勤处|升级制造|行前备战|特勤处/.test(t1)) {
      if (!enterLobby()) {
        util.log("进入大厅失败，无法读取制造列表");
        util.toastMsg("进入大厅失败，无法读取制造列表");
        return false;
      }
    }
  }

  var res = specialOps.scanCatalog();
  if (res && res.ok) {
    util.toastMsg("制造列表读取完成：共 " + res.total + " 项");
  } else {
    util.toastMsg("读取制造列表失败：" + ((res && res.reason) || "请查看日志"));
  }
  try {
    var me = String(context.getPackageName());
    if (me) app.launch(me);
  } catch (eBack) { /* ignore */ }
  return !!(res && res.ok);
}

module.exports = {
  run: run,
  scanCraft: scanCraft,
  singleAccount: singleAccount
};
