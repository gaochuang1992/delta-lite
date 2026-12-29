/**
 * 洲小工具 Lite（开源单账号版）—— 自动化执行入口
 * 运行环境: AutoJs6 6.8.0 (Rhino)
 */
var cfg = require("./config.js");
var util = require("./lib/util.js");
var a11y = require("./lib/a11y.js");
var ocrMod = require("./lib/ocr.js");
var state = require("./lib/state.js");
var craftState = require("./lib/craftState.js");
var game = require("./lib/game.js");
var S = state.S;
var singleRun = require("./flows/singleRun.js");

var FLAG = "running.flag";

function flagPath() { return util.dataPath(FLAG); }

function markRunning() {
  try { files.write(flagPath(), String(Date.now())); } catch (e) { /* ignore */ }
}

function clearRunning() {
  try { files.remove(flagPath()); } catch (e) { /* ignore */ }
}

function reloadConfig(why) {
  try {
    cfg.reload();
  } catch (e) {
    util.log("重载配置失败: " + e);
  }
}

function stopOtherInstances() {
  var killed = 0;
  try {
    var me = engines.myEngine();
    var meSrc = "";
    try { meSrc = String(me.getSource()); } catch (e0) { meSrc = ""; }
    var all = engines.all();
    for (var i = 0; i < all.length; i++) {
      var eng = all[i];
      if (!eng || eng === me) continue;
      var src = "";
      try { src = String(eng.getSource()); } catch (e1) { src = ""; }
      if (!src || src.indexOf("delta") < 0) continue;
      if (meSrc && src === meSrc) continue;
      try {
        eng.forceStop();
        killed++;
      } catch (e2) { /* ignore */ }
    }
  } catch (e3) { /* ignore */ }
  return killed;
}

function exitGame() {
  var pkg = S.pkg;
  if (!pkg) return true;
  if (!game.foreground(pkg)) return true;

  for (var i = 1; i <= 3 && S.running; i++) {
    if (!game.foreground(pkg)) {
      util.log("游戏已退出");
      return true;
    }

    try { back(); } catch (e0) { /* ignore */ }
    sleep(1600);

    var clicked = false;
    try {
      var btn = textMatches(/^(确定|确认|退出游戏|退出)$/).findOnce();
      if (btn) {
        try { btn.click(); } catch (e3) { /* ignore */ }
        clicked = true;
      }
    } catch (e1) { /* ignore */ }

    var dialogSeen = false;
    if (!clicked && ocrMod.available()) {
      try {
        var list = ocrMod.items();
        for (var k = 0; k < list.length; k++) {
          var t = String(list[k].text || "");
          if (/是否退出游戏|退出游戏/.test(t)) dialogSeen = true;
          if (/^(确定|确认|退出游戏|退出)$/.test(t)) {
            util.clickAt(list[k].cx, list[k].cy);
            clicked = true;
            break;
          }
        }
      } catch (e4) { /* ignore */ }
    }

    if (!clicked && (!ocrMod.available() || dialogSeen)) {
      util.clickPoint(0.599, 0.687, 4);
      clicked = true;
    }

    if (clicked) {
      for (var w = 0; w < 20 && S.running; w++) {
        sleep(500);
        if (!game.foreground(pkg)) {
          util.log("游戏已退出");
          return true;
        }
      }
    }

    if (!game.foreground(pkg)) {
      util.log("游戏已退出");
      return true;
    }
  }

  return !game.foreground(pkg);
}

/** 距离下次制造完成还有多少毫秒；0 = 立即执行 */
function dueWaitMs() {
  var key = cfg.singleKey || "default";
  var e = craftState.earliest(key);
  if (!e) return 0;
  var margin = (cfg.session && cfg.session.dueMarginSec ? cfg.session.dueMarginSec : 60) * 1000;
  var w = (e - margin) - Date.now();
  return w > 0 ? w : 0;
}

function leaveGameIdle(waitMs) {
  var acts = [];

  if (cfg.daemon.homeWhenIdle !== false) {
    var keepOn = (cfg.daemon.releaseWakeLock === false);
    var act = keepOn ? String(cfg.daemon.idleAction || "exitgame") : "exitgame";
    var left = false;

    if (act === "exitgame") {
      left = exitGame();
      acts.push(left ? "退出游戏" : "退出游戏失败");
    } else if (act === "home") {
      try { home(); sleep(600); left = true; acts.push("回桌面"); } catch (eH) { /* ignore */ }
    } else {
      try {
        var me = String(context.getPackageName());
        app.launch(me);
        sleep(1200);
        var cur = "";
        try { cur = String(currentPackage()); } catch (eCur) { cur = ""; }
        if (cur === me) {
          left = true;
          acts.push("回到 APP 界面");
        }
      } catch (eA) { /* ignore */ }
    }

    if (!left) {
      try {
        var me2 = String(context.getPackageName());
        app.launch(me2);
        sleep(1000);
        var cur2 = "";
        try { cur2 = String(currentPackage()); } catch (eC2) { cur2 = ""; }
        if (cur2 === me2) acts.push("回到 APP 界面(兜底)");
        else { home(); sleep(600); acts.push("回桌面(兜底)"); }
      } catch (eH2) {
        try { home(); sleep(600); acts.push("回桌面(兜底)"); } catch (eH3) { /* ignore */ }
      }
    }
  }

  if (cfg.daemon.releaseWakeLock !== false) {
    try {
      device.cancelKeepingAwake();
      acts.push("释放唤醒锁(允许锁屏)");
    } catch (eC) { /* ignore */ }
  } else {
    try { device.keepScreenOn(); } catch (eK2) { /* ignore */ }
    acts.push("保持屏幕常亮");
  }

  util.log("空闲 " + Math.round((waitMs || 0) / 60000) + " 分钟 → " + acts.join(" + "));
}

function daemonLoop() {
  util.log("== 常驻定时模式（单账号智能轮询） ==");
  try { device.keepScreenOn(); } catch (e0) { /* ignore */ }
  var lastArm = Date.now();
  var lastLog = 0;
  var lastReload = 0;
  var fails = 0;
  var idle = false;
  reloadConfig("启动");

  while (S.running) {
    reloadConfig("轮次开始");

    if (idle) {
      idle = false;
      try { device.keepScreenOn(); } catch (eK) { /* ignore */ }
    }
    if (!util.wakeScreen()) {
      util.log("屏幕未点亮（锁屏中）→ 60 秒后重试；请解锁或开启「充电时不锁屏」");
      sleep(60000);
      continue;
    }

    var ok = false;
    try {
      ok = singleRun.run();
    } catch (e1) {
      util.log("本轮异常: " + e1);
    }

    // 安全/封禁/交易行验证弹窗熔断：立即终止常驻循环，不再重试
    if (S.securityTripped) {
      util.log("⛔ 安全弹窗熔断已触发 → 立即终止常驻循环，请检查账号状态后再运行");
      break;
    }

    util.log(ok ? "===== 本轮执行成功 =====" : "===== 本轮执行失败 =====");

    fails = ok ? 0 : fails + 1;
    if (!S.running) break;

    if (!idle) {
      var waitNow = dueWaitMs();
      if (waitNow > (cfg.daemon.idleAfterMs || 5 * 60000)) {
        idle = true;
        leaveGameIdle(waitNow);
      }
    }

    var backoff = ok ? 120000 : Math.min(60 * 60000, 120000 * Math.pow(2, Math.min(fails - 1, 5)));
    if (!ok) {
      util.log("连续失败 " + fails + " 次 → " + Math.round(backoff / 60000) + " 分钟后再试");
    }

    var guard = Date.now() + backoff;
    while (Date.now() < guard && S.running) sleep(1000);

    while (S.running) {
      if (Date.now() - lastReload > 30000) {
        lastReload = Date.now();
        reloadConfig("等待中");
      }

      var wait = dueWaitMs();
      if (wait <= 0) break;

      if (!idle && wait > (cfg.daemon.idleAfterMs || 5 * 60000)) {
        idle = true;
        leaveGameIdle(wait);
      }

      if (Date.now() - lastLog > 600000) {
        lastLog = Date.now();
        util.log("距离下次制造完成还有约 " + Math.round(wait / 60000) + " 分钟，等待中…");
      }
      if (!idle && Date.now() - lastArm > 300000) {
        lastArm = Date.now();
        try { device.keepScreenOn(); } catch (eArm) { /* ignore */ }
      }
      sleep(Math.min(wait, 60000));
    }
  }

  util.log("== 常驻模式结束 ==");
}

function main() {
  S.cfg = cfg;
  S.startedAt = Date.now();

  var scanCraftMode = false;
  try {
    var spath = util.dataPath("scan-craft.flag");
    if (files.exists(spath)) {
      scanCraftMode = true;
      files.remove(spath);
    }
  } catch (eSc) { /* ignore */ }

  try {
    var fpath = util.dataPath("force-run.flag");
    if (files.exists(fpath)) {
      S.forceRun = true;
      files.remove(fpath);
    }
  } catch (eF) { /* ignore */ }

  util.setLogFile("run.log");
  util.initScreen();
  util.log("洲小工具 Lite（开源单账号版）启动");
  util.log("数据目录: " + util.dataDir());

  try {
    var keep = (cfg.debug && cfg.debug.keepShots) ? cfg.debug.keepShots : 12;
    var n1 = util.pruneDir(util.dataDir() + "/debug", keep);
    var n2 = util.pruneDir(util.dataDir() + "/shots", keep * 2);
    var keepFail = (cfg.debug && typeof cfg.debug.keepFailShots === "number") ? cfg.debug.keepFailShots : 50;
    var n3 = keepFail < 0 ? 0 : util.pruneDir(util.dataDir() + "/debug/fail", keepFail);
    if (n1 + n2 + n3 > 0) util.log("已清理旧截图 " + (n1 + n2 + n3) + " 张");
  } catch (eP) { /* ignore */ }

  var killed = stopOtherInstances();
  if (killed > 0) util.log("已终止 " + killed + " 个残留的旧实例");

  try { device.keepScreenOn(10 * 60 * 1000); } catch (e3) { /* ignore */ }
  try {
    events.observeKey();
    events.on("key_down", function (keyCode) {
      if (keyCode === keys.volume_down) {
        util.log("收到音量减键，准备停止");
        state.stop("音量键");
      }
    });
  } catch (e4) { /* ignore */ }

  if (!a11y.ensure(20000)) {
    var myName = "洲小工具 Lite";
    try { myName = String(app.getAppName(context.getPackageName()) || myName); } catch (eN) { /* ignore */ }
    util.log("无障碍服务未连接：设置 → 无障碍 → 已下载的应用 → " + myName + " → 打开");
    util.toastMsg("请先在系统设置里为「" + myName + "」开启无障碍服务");
    return;
  }
  try { auto.setMode("fast"); } catch (e5) { /* ignore */ }

  if (!ocrMod.available()) {
    util.log("尝试唤醒 OCR 插件...");
    ocrMod.wake();
    sleep(2500);
  }

  if (!util.prepareCapture(2)) {
    util.log("截图权限申请失败 → 请允许屏幕录制/投屏权限后重试");
    util.toastMsg("需要截图权限：请重新运行并允许投屏");
    return;
  }

  if (ocrMod.available()) {
    if (ocrMod.ping()) util.log("OCR 可用: " + ocrMod.engineName());
    else util.log("OCR 探活失败: " + (ocrMod.reason() || "未知"));
  }

  if (!ocrMod.available() && cfg.ui.requireOcrForSession !== false) {
    util.log("OCR 不可用 → 特勤处识别需要 OCR 插件，本次不执行");
    util.toastMsg("OCR 不可用，请启用 Rapid OCR 插件");
    return;
  }

  if (scanCraftMode) {
    var scanOk = singleRun.scanCraft();
    util.log(scanOk ? "===== 制造列表读取成功 =====" : "===== 制造列表读取失败 =====");
    S.running = false;
    return;
  }

  if (cfg.daemon && cfg.daemon.enabled) {
    daemonLoop();
    return;
  }

  var ok = singleRun.run();
  util.log(ok ? "===== 执行成功 =====" : "===== 执行失败 =====");
  S.running = false;
}

markRunning();
try {
  main();
} catch (e) {
  try { util.log("脚本异常: " + e); } catch (e1) { /* ignore */ }
  try { util.toastMsg("脚本异常: " + e); } catch (e3) { /* ignore */ }
}
clearRunning();
