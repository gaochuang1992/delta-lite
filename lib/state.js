/**
 * 全局运行状态（所有模块 require 同一份实例）
 */
var S = {
  /** 是否继续运行（外部停止时置 false） */
  running: true,
  /** 本次运行的配置（main.js 注入） */
  cfg: null,
  /** 开始时间戳 */
  startedAt: 0,
  /** 横屏尺寸（宽 > 高） */
  W: 0,
  H: 0,
  /** 游戏包名 / QQ 包名 */
  pkg: "",
  pkgQQ: "",
  /** 上一次识别到的界面状态，用于日志去重 */
  lastState: "",
  /** 最近一次文字快照，排错用 */
  lastPool: "",
  /** 是否已经点过「切换账号」 */
  switched: false,
  /** 上一次 login.run 的结果: "OK" / "INGAME" / "" */
  lastLoginResult: "",
  /** 安全弹窗熔断标记：触发后立即停止整轮与常驻循环，不再重试或切号 */
  securityTripped: false,
  securityReason: "",
  /** 统计 */
  stats: { qqClicks: 0, agreeClicks: 0, switchClicks: 0, accountClicks: 0 }
};

/** 主动停止（供将来的悬浮窗 / 音量键使用） */
function stop(reason) {
  S.running = false;
  S.lastState = "STOPPED";
  try { S.stopReason = reason || "手动停止"; } catch (e) { /* ignore */ }
}

module.exports = {
  S: S,
  stop: stop
};
