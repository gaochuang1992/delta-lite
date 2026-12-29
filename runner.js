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
var craftCatalog = require("./lib/craftCatalog.js");
var cloud = require("./lib/cloud.js");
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

/** 距离下次制造完成还有多少毫秒（含风控随机延时）；0 = 立即执行 */
function dueWaitMs() {
  var key = cfg.singleKey || "default";
  var e = craftState.earliest(key);
  if (!e) return 0;
  var margin = (cfg.session && cfg.session.dueMarginSec ? cfg.session.dueMarginSec : 60) * 1000;
  var delayMs = cloud.getCraftRandomDelayMs(e);
  var w = (e - margin + delayMs) - Date.now();
  return w > 0 ? w : 0;
}

/** 处理平台下发的远程指令；返回 true 表示需要立刻唤醒执行 */
function handleCloudCommands(cmds) {
  if (!cmds || !cmds.length) return false;
  var wakeNow = false;
  for (var i = 0; i < cmds.length; i++) {
    var cmd = cmds[i];
    if (!cmd || !cmd.type) continue;
    util.log("[cloud] 收到远程指令: " + cmd.type + " (" + (cmd.commandId || "") + ")");
    if (cmd.type === "run_now") {
      S.forceRun = true;
      wakeNow = true;
      cloud.reportTaskLogs([{
        taskType: "system",
        status: "success",
        summary: "已接收立即执行指令",
        commandId: cmd.commandId
      }]);
    } else if (cmd.type === "scan_catalog") {
      var scanOk = false;
      try {
        scanOk = singleRun.scanCraft();
        var cat = craftCatalog.load(true);
        if (cat && cat.stations) cloud.reportCatalog(cat.stations);
      } catch (eSc) {
        util.log("[cloud] 执行 scan_catalog 异常: " + eSc);
      }
      cloud.reportTaskLogs([{
        taskType: "system",
        status: scanOk ? "success" : "failed",
        summary: scanOk ? "扫描制造列表并已上报平台" : "扫描制造列表失败",
        commandId: cmd.commandId
      }]);
    } else if (cmd.type === "pause" || cmd.type === "resume" || cmd.type === "clear_trip" || cmd.type === "sync_config") {
      cloud.syncConfig();
      if (cmd.type === "clear_trip") S.securityTripped = false;
      cloud.reportTaskLogs([{
        taskType: "system",
        status: "success",
        summary: "已执行平台指令: " + cmd.type,
        commandId: cmd.commandId
      }]);
    }
  }
  return wakeNow;
}

/** 将本机 4 台制造进度与基础信息上报至群控平台 */
function reportSingleAccountToCloud() {
  if (!cloud.isEnabled()) return;
  try {
    var key = cfg.singleKey || "default";
    var st = craftState.load(true);
    var stationsState = (st && st.accounts && st.accounts[key]) || {};
    cloud.reportAccounts([{
      accountKey: key,
      stationsState: stationsState
    }]);
  } catch (e) {
    util.log("[cloud] 上报账号状态异常: " + e);
  }
}

/** 空闲省电处理：单账号版不退出游戏/账号，仅按开关决定是否释放唤醒锁 */
function leaveGameIdle(waitMs) {
  var acts = [];
  if (cfg.daemon.releaseWakeLock !== false) {
    try {
      device.cancelKeepingAwake();
      acts.push("释放唤醒锁(允许锁屏)");
    } catch (eC) { /* ignore */ }
  } else {
    try { device.keepScreenOn(); } catch (eK2) { /* ignore */ }
    acts.push("保持屏幕常亮");
  }

  util.log("空闲 " + Math.round((waitMs || 0) / 60000) + " 分钟（不退出游戏）→ " + acts.join(" + "));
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
    handleCloudCommands(cloud.tickHeartbeat("idle", false));

    // 平台暂停调度检查
    if (cloud.isPaused()) {
      if (!idle) { idle = true; leaveGameIdle(60000); }
      sleep(15000);
      continue;
    }

    // 休眠时间窗检查（如 00:00-08:00 不操作）
    var sleepWin = cloud.checkSleepWindow();
    if (sleepWin.sleeping && !S.forceRun) {
      if (!idle) {
        idle = true;
        util.log("[休眠] 当前处于休眠时段 (" + sleepWin.window + ")，暂不操作");
        leaveGameIdle(sleepWin.waitMs);
      }
      if (handleCloudCommands(cloud.tickHeartbeat("sleeping", false))) continue;
      sleep(Math.min(sleepWin.waitMs, 30000));
      continue;
    }

    if (idle) {
      idle = false;
      try { device.keepScreenOn(); } catch (eK) { /* ignore */ }
    }
    if (!util.wakeScreen()) {
      util.log("屏幕未点亮（锁屏中）→ 60 秒后重试；请解锁或开启「充电时不锁屏」");
      sleep(60000);
      continue;
    }

    cloud.tickHeartbeat("running", true);
    var roundStart = Date.now();
    var ok = false;
    try {
      ok = singleRun.run();
    } catch (e1) {
      util.log("本轮异常: " + e1);
    }

    // 安全/封禁/交易行验证弹窗熔断：立即上报平台并终止常驻循环
    if (S.securityTripped) {
      util.log("⛔ 安全弹窗熔断已触发 → 立即终止常驻循环，请检查账号状态后再运行");
      cloud.reportTaskLogs([{
        accountKey: cfg.singleKey || "default",
        taskType: "risk_trip",
        status: "failed",
        summary: "触发安全/验证弹窗熔断，端侧已自动停机",
        durationMs: Date.now() - roundStart
      }]);
      break;
    }

    util.log(ok ? "===== 本轮执行成功 =====" : "===== 本轮执行失败 =====");
    reportSingleAccountToCloud();
    cloud.reportTaskLogs([{
      accountKey: cfg.singleKey || "default",
      taskType: "craft",
      status: ok ? "success" : "failed",
      summary: ok ? "特勤处轮询执行完成" : "特勤处轮询执行失败",
      durationMs: Date.now() - roundStart
    }]);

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

      if (handleCloudCommands(cloud.tickHeartbeat("idle", false))) break;
      if (cloud.isPaused()) {
        sleep(15000);
        continue;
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
