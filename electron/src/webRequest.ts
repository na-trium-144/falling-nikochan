import { session } from "electron";

export const BACKEND_PREFIX = "https://nikochan.utcode.net";
export const BACKEND_ALT_PREFIX = "https://nikochan-v.utcode.net";

export function registerWebRequestHandlers() {
  session.defaultSession.webRequest.onBeforeSendHeaders(
    {
      urls: [
        "*://*.youtube.com/*",
        "*://*.youtube-nocookie.com/*",
        "*://*.googlevideo.com/*",
      ],
    },
    (details, callback) => {
      // YouTubeはカスタムプロトコルのページで153エラーを返すので、
      // 任意の有効なHTTPS/HTTP URL を設定しておく
      details.requestHeaders["Referer"] = "https://localhost:5173/";
      callback({ requestHeaders: details.requestHeaders });
    }
  );
}
