/**
 * 消息推送模块（支持 企业微信 / 钉钉 / Server酱 三选一）
 * ------------------------------------------------------------------
 * 配置来源: S.cfg.notify（支持热加载）
 * {
 *   channel: "none" | "wecom" | "dingtalk" | "serverchan",
 *   url: "",         // Webhook 地址 或 Server酱 SendKey
 *   secret: "",      // 钉钉机器人加签密钥（可选）
 *   onSuccess: true, // 制造成功推送
 *   onFail: true     // 制造失败推送
 * }
 *
 * 写法保持 ES5，兼容 AutoJs6 6.8.0 (Rhino)。
 */
var util = require("./util.js");
var S = require("./state.js").S;

var CHANNELS = {
  none: "关闭",
  wecom: "企业微信",
  dingtalk: "钉钉",
  serverchan: "Server酱"
};

function channelLabel(ch) {
  return CHANNELS[ch] || CHANNELS.none;
}

function pad2(n) {
  return n < 10 ? "0" + n : "" + n;
}

function fmtNow() {
  var d = new Date();
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) +
    " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds());
}

function fmtFinish(ts) {
  if (!ts) return "";
  var d = new Date(ts);
  var now = new Date();
  var hm = pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  if (d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate()) {
    return "今天 " + hm;
  }
  return (d.getMonth() + 1) + "月" + d.getDate() + "日 " + hm;
}

function fmtDuration(sec) {
  var s = Math.max(0, Math.round(sec || 0));
  var h = Math.floor(s / 3600);
  var m = Math.floor((s % 3600) / 60);
  if (h > 0 && m > 0) return h + "小时" + m + "分钟";
  if (h > 0) return h + "小时";
  return Math.max(1, m) + "分钟";
}

/** 计算钉钉加签 URL（HmacSHA256 + Base64 + URL Encode） */
function buildDingTalkUrl(baseUrl, secret) {
  var u = String(baseUrl || "").trim();
  var sec = String(secret || "").trim();
  if (!sec) return u;
  try {
    var ts = String(Date.now());
    var strToSign = ts + "\n" + sec;
    var mac = javax.crypto.Mac.getInstance("HmacSHA256");
    var keySpec = new javax.crypto.spec.SecretKeySpec(
      new java.lang.String(sec).getBytes("UTF-8"),
      "HmacSHA256"
    );
    mac.init(keySpec);
    var signBytes = mac.doFinal(new java.lang.String(strToSign).getBytes("UTF-8"));
    var b64 = android.util.Base64.encodeToString(signBytes, android.util.Base64.NO_WRAP);
    var sign = java.net.URLEncoder.encode(String(b64), "UTF-8");
    var sep = u.indexOf("?") >= 0 ? "&" : "?";
    return u + sep + "timestamp=" + ts + "&sign=" + sign;
  } catch (e) {
    util.log("钉钉加签失败: " + e);
    return u;
  }
}

/** 构造 Server酱 推送地址：支持直接填 SendKey（Turbo / Server酱³）或完整 URL */
function buildServerChanUrl(urlOrKey) {
  var s = String(urlOrKey || "").trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s;
  // Server酱³ SendKey 格式: sctp<uid>t...
  var m3 = s.match(/^sctp(\d+)t/i);
  if (m3) {
    return "https://" + m3[1] + ".push.ft07.com/send/" + encodeURIComponent(s) + ".send";
  }
  // Server酱 Turbo 默认格式: SCT...
  return "https://sctapi.ftqq.com/" + encodeURIComponent(s) + ".send";
}

/** 发送 JSON POST 请求，返回 { ok, statusCode, body, error } */
function postJson(url, payload) {
  try {
    var res = http.postJson(url, payload, {
      headers: { "Content-Type": "application/json; charset=utf-8" }
    });
    if (!res) return { ok: false, statusCode: 0, body: "", error: "无响应" };
    var code = res.statusCode || 0;
    var body = "";
    try { body = String(res.body.string() || ""); } catch (eB) { body = ""; }
    return { ok: code >= 200 && code < 300, statusCode: code, body: body, error: "" };
  } catch (e) {
    return { ok: false, statusCode: 0, body: "", error: String(e) };
  }
}

/**
 * 同步发送一条推送（注意：不要直接在 Android UI 主线程调用，UI 里请用 sendAsync）。
 * 返回 { ok: boolean, message: string }
 */
function send(title, content, overrideCfg) {
  var nc = overrideCfg || (S.cfg && S.cfg.notify) || {};
  var ch = String(nc.channel || "none").trim().toLowerCase();
  if (!ch || ch === "none") {
    return { ok: false, message: "推送未开启" };
  }

  var rawUrl = String(nc.url || "").trim();
  if (!rawUrl) {
    return { ok: false, message: "未配置 Webhook 地址或 SendKey" };
  }

  var t = String(title || "洲小工具通知");
  var c = String(content || "");
  var targetUrl = "";
  var payload = null;

  if (ch === "wecom") {
    targetUrl = rawUrl;
    payload = {
      msgtype: "text",
      text: {
        content: t + (c ? ("\n" + c) : "")
      }
    };
  } else if (ch === "dingtalk") {
    targetUrl = buildDingTalkUrl(rawUrl, nc.secret || "");
    payload = {
      msgtype: "text",
      text: {
        content: t + (c ? ("\n" + c) : "")
      }
    };
  } else if (ch === "serverchan") {
    targetUrl = buildServerChanUrl(rawUrl);
    payload = {
      title: t,
      desp: c || t
    };
  } else {
    return { ok: false, message: "不支持的推送渠道: " + ch };
  }

  var r = postJson(targetUrl, payload);
  if (!r.ok) {
    var errMsg = r.error || ("HTTP " + r.statusCode + (r.body ? (": " + r.body.slice(0, 120)) : ""));
    util.log("推送失败(" + channelLabel(ch) + "): " + errMsg);
    return { ok: false, message: errMsg };
  }

  // 解析各平台业务错误码
  try {
    var obj = JSON.parse(r.body);
    if (obj && typeof obj === "object") {
      if ((ch === "wecom" || ch === "dingtalk") && typeof obj.errcode === "number" && obj.errcode !== 0) {
        var em1 = "errcode=" + obj.errcode + " " + (obj.errmsg || "");
        util.log("推送被拒(" + channelLabel(ch) + "): " + em1);
        return { ok: false, message: em1 };
      }
      if (ch === "serverchan" && typeof obj.code === "number" && obj.code !== 0) {
        var em2 = "code=" + obj.code + " " + (obj.message || obj.info || "");
        util.log("推送被拒(Server酱): " + em2);
        return { ok: false, message: em2 };
      }
    }
  } catch (eJ) { /* 非 JSON 响应且 HTTP 2xx 视为成功 */ }

  util.log("推送成功(" + channelLabel(ch) + "): " + t);
  return { ok: true, message: "推送成功" };
}

/** 异步发送推送（独立线程，不阻塞自动化或 UI 主线程） */
function sendAsync(title, content, callback, overrideCfg) {
  try {
    threads.start(function () {
      var res = { ok: false, message: "未知错误" };
      try {
        res = send(title, content, overrideCfg);
      } catch (e) {
        res = { ok: false, message: String(e) };
      }
      if (typeof callback === "function") {
        try { callback(res); } catch (eCb) { /* ignore */ }
      }
    });
  } catch (eTh) {
    var r = send(title, content, overrideCfg);
    if (typeof callback === "function") {
      try { callback(r); } catch (eCb2) { /* ignore */ }
    }
  }
}

function getNotifyCfg() {
  return (S.cfg && S.cfg.notify) || {};
}

/** 制造成功推送 */
function notifyCraftSuccess(accountLabel, station, itemName, remainSec) {
  var nc = getNotifyCfg();
  if (!nc.channel || nc.channel === "none") return;
  if (nc.onSuccess === false) return;

  var title = "【洲小工具】制造成功 · " + station;
  var lines = [];
  if (accountLabel) lines.push("账号：" + accountLabel);
  lines.push("制造台：" + station);
  if (itemName) lines.push("物品：" + itemName);
  if (remainSec && remainSec > 0) {
    lines.push("耗时：" + fmtDuration(remainSec));
    lines.push("预计完成：" + fmtFinish(Date.now() + remainSec * 1000));
  }
  lines.push("时间：" + fmtNow());
  sendAsync(title, lines.join("\n"));
}

/** 制造失败推送 */
function notifyCraftFail(accountLabel, station, itemName, reason) {
  var nc = getNotifyCfg();
  if (!nc.channel || nc.channel === "none") return;
  if (nc.onFail === false) return;

  var title = "【洲小工具】制造失败 · " + station;
  var lines = [];
  if (accountLabel) lines.push("账号：" + accountLabel);
  lines.push("制造台：" + station);
  if (itemName) lines.push("目标物品：" + itemName);
  lines.push("原因：" + (reason || "补产未成功，请查看日志"));
  lines.push("时间：" + fmtNow());
  sendAsync(title, lines.join("\n"));
}

/** 安全/封禁弹窗熔断告警推送（只要开启了推送渠道就强制推送，不受成功/失败开关限制） */
function notifySecurityAlert(accountLabel, detail) {
  var nc = getNotifyCfg();
  if (!nc.channel || nc.channel === "none") return;

  var title = "【洲小工具】安全弹窗熔断告警";
  var lines = [];
  if (accountLabel) lines.push("涉及账号：" + accountLabel);
  lines.push("状态：检测到安全/封禁提示弹窗，已立即熔断停止脚本");
  if (detail) lines.push("识别内容：" + String(detail).replace(/\s+/g, " ").slice(0, 140));
  lines.push("时间：" + fmtNow());
  sendAsync(title, lines.join("\n"));
}

module.exports = {
  CHANNELS: CHANNELS,
  channelLabel: channelLabel,
  buildDingTalkUrl: buildDingTalkUrl,
  buildServerChanUrl: buildServerChanUrl,
  send: send,
  sendAsync: sendAsync,
  notifyCraftSuccess: notifyCraftSuccess,
  notifyCraftFail: notifyCraftFail,
  notifySecurityAlert: notifySecurityAlert
};
