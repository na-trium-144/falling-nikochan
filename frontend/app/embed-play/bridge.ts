import { useEffect } from "react";
import { NikochanEmbedCommands, NikochanEmbedEvents } from "./message";

// Extend window for bridge
declare global {
  interface Window {
    nikochanEmbed?: NikochanEmbedCommands;
    flutter_inappwebview?: {
      callHandler(name: string, ...args: any[]): Promise<any>;
    };
  }
}

// Helper to send to Host (supports both native flutter_inappwebview and Web postMessage)
export function notifyHost<Handler extends keyof NikochanEmbedEvents>(
  handlerName: Handler,
  data: NikochanEmbedEvents[Handler]
) {
  // Native WebView bridge
  if (
    typeof window !== "undefined" &&
    window.flutter_inappwebview?.callHandler
  ) {
    window.flutter_inappwebview.callHandler(handlerName, data);
  }

  // Web environment: postMessage to parent window (Host iframe)
  if (typeof window !== "undefined") {
    const payload = {
      type: "nikochanEmbed",
      handler: handlerName,
      data: data,
    };
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(payload, "*");
    }
    window.postMessage(payload, "*");
  }

  // console.log(`[Embed Bridge] ${handlerName}:`, data);
}

export function useCommandHandler(embed: NikochanEmbedCommands | undefined) {
  useEffect(() => {
    const firstInit = !window.nikochanEmbed;
    window.nikochanEmbed = embed;
    if (firstInit) {
      console.log(
        `${window.location.href} loaded. See ${window.location.origin}/embed-play/docs for usage.`
      );
      notifyHost("onLoaded", null);
    }

    const handleCommandMessage = ({ data }: MessageEvent) => {
      if (typeof data === "string") {
        try {
          data = JSON.parse(data);
        } catch {
          // Ignore invalid JSON
        }
      }
      if (
        data &&
        typeof data === "object" &&
        data.type === "nikochanEmbed" &&
        data.action
      ) {
        const { action, args } = data;
        if (embed && Object.hasOwn(embed, action)) {
          try {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type, prefer-spread
            (embed[action as keyof NikochanEmbedCommands] as Function).apply(
              null,
              Array.isArray(args) ? args : [args]
            );
          } catch (e) {
            console.error(e);
            notifyHost("onError", String(e));
          }
        }
      }
    };

    window.addEventListener("message", handleCommandMessage);
    return () => {
      window.removeEventListener("message", handleCommandMessage);
    };
  }, [embed]);
}
