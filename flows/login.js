/**
 * 洲小工具 Lite · 启动游戏 + 单账号 QQ 直登
 * ------------------------------------------------------------------
 * 说明：单账号开源版不做多账号切换与账号列表轮询；
 *       若游戏已记住登录态（直接进入模式页/大厅），则直接返回成功。
 */
var util = require("../lib/util.js");
var ui = require("../lib/ui.js");
var game = require("../lib/game.js");
var S = require("../lib/state.js").S;

var RE = {
  agreeExact: /^\s*同意\s*$/m,
  authHint: /申请使用|切换账号/,
  loginBtn: /(QQ|微信)\s*登录/,
  loginQQ: /QQ\s*登录/,
  enter: /进入游戏|开始游戏|点击进入|点击屏幕继续/
};

function cfg() { return S.cfg; }

function detect() {
  var cur = ui.foregroundPackage();
  if (cur) {
    var me = "";
    try { me = String(context.getPackageName()); } catch (e0) { me = ""; }
    if (me && cur === me) return "UNKNOWN";
    if (cur.indexOf("launcher") >= 0 || cur.indexOf("miui.home") >= 0) return "UNKNOWN";
  }

  var all = ui.pool();
  var qqFg = cur === cfg().qq.package;
  var gameFg = game.foreground(S.pkg);
  if (RE.agreeExact.test(all) && RE.authHint.test(all) && (qqFg || !gameFg)) return "AUTH";
  if (RE.loginBtn.test(all)) return "LOGIN";
  if (RE.enter.test(all) && gameFg) return "ENTER";
  return "UNKNOWN";
}

function waitAuth(timeoutMs) {
  var end = Date.now() + timeoutMs;
  while (Date.now() < end && S.running) {
    var st = detect();
    if (st === "AUTH") return st;
    sleep(900);
  }
  return "";
}

function startGame() {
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

  S.pkgQQ = cfg().qq.package;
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
  return true;
}

function waitLoginUi(timeoutMs) {
  var start = Date.now();
  var end = start + timeoutMs;
  while (Date.now() < end && S.running) {
    var st = detect();
    if (st === "LOGIN" || st === "AUTH") return st;
    if (st === "ENTER") {
      util.log("点『进入』: " + ui.tapAny(cfg().ui.enterGameTexts));
      sleep(1500);
      continue;
    }
    if (Date.now() - start > 3000) {
      var im = util.capture();
      if (im) {
        var g1 = util.colorCount(im, 0.125 * S.W, 0.907 * S.H, 0.09 * S.W, 0.028 * S.H, 2, "green");
        var g2 = util.colorCount(im, 0.885 * S.W, 0.915 * S.H, 0.09 * S.W, 0.03 * S.H, 2, "green");
        if (g1 >= 60 || g2 >= 60) {
          util.log("检测到模式页/大厅绿色按钮 → 游戏已处于登录状态");
          return "INGAME";
        }
      }
    }
    if (Date.now() - start > 5000) {
      var anchor = ui.loginAnchorVisible();
      if (anchor === true) return "LOGIN";
      if (anchor === false && Date.now() - start > 45000) return "INGAME";
    }
    sleep(2200);
  }
  return "";
}

function ensureAgreement() {
  if (!cfg().ui.agreementCheckbox) return true;
  var checked = ui.checkboxChecked();
  if (checked === true) return true;
  if (checked === false) {
    util.log("协议未勾选 → 点击勾选");
    var p = cfg().points.agreementBox;
    util.clickPoint(p[0], p[1], 3);
    util.gap();
  }
  return true;
}

function tapQQLogin() {
  if (ui.tapText(RE.loginQQ)) {
    util.log("点击『QQ登录』（文字定位）");
    return true;
  }
  if (!cfg().ui.allowCoordinateFallback) return false;
  var anchor = ui.loginAnchorVisible();
  if (anchor === false) return false;
  if (anchor === null && !cfg().ui.allowUnverifiedClick) return false;
  var p = cfg().points.loginQQ;
  util.clickPoint(p[0], p[1], 8);
  util.log("点击『QQ登录』（坐标）");
  return true;
}

function tapAgree() {
  if (ui.tapText(/^\s*同意\s*$/)) {
    util.log("点击『同意』（精确匹配）");
    return true;
  }
  if (cfg().ui.allowCoordinateFallback) {
    var p = cfg().points.authAgree;
    util.clickPoint(p[0], p[1], 6);
    util.log("点击『同意』（坐标）");
    return true;
  }
  return false;
}

function waitBackToGame(timeoutMs) {
  var end = Date.now() + timeoutMs;
  while (Date.now() < end && S.running) {
    if (game.foreground(S.pkg)) {
      var anchor = ui.loginAnchorVisible(true);
      if (anchor !== true) {
        sleep(3000);
        if (game.foreground(S.pkg)) return true;
      }
    }
    sleep(1500);
  }
  return false;
}

function run() {
  if (!startGame()) return false;

  var st = waitLoginUi(90000);
  util.log("启动后界面状态: " + (st || "未识别"));

  if (st === "INGAME") {
    util.log("游戏已自动登录，跳过 QQ 授权");
    return true;
  }

  if (st === "LOGIN" || st === "") {
    ensureAgreement();
    if (!tapQQLogin()) {
      util.log("未能点击「QQ登录」");
      return false;
    }
    st = waitAuth(cfg().timing.authMs || 25000);
    if (st !== "AUTH") {
      util.log("等待 QQ 授权页超时");
      return false;
    }
  }

  if (st === "AUTH") {
    sleep(800);
    tapAgree();
    sleep(2500);
    if (detect() === "AUTH") {
      util.log("「同意」未生效，补点一次");
      tapAgree();
    }
  }

  util.log("等待游戏回到前台...");
  if (!waitBackToGame(cfg().timing.lobbyMs || 90000)) {
    util.log("等待返回游戏超时");
    return false;
  }
  util.log("单账号登录完成");
  return true;
}

module.exports = {
  run: run,
  detect: detect
};
