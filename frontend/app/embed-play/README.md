Headless game engine to be used inside WebView / IFrame.

This API is not stable and may undergo breaking changes without notice.

The page runs the game logic (Judge, timing, scoring) inside the WebView or IFrame.
Input (touch/keyboard) is handled but nothing will be displayed in the page.

URL: https://nikochan.utcode.net/embed-play

API documentation: https://nikochan.utcode.net/embed-play/docs (HTML) or https://nikochan.utcode.net/embed-play/docs/docs.md (Single-page markdown)

## Host → Web

Call function defined in `window.nikochanEmbed`:
```js
window.nikochanEmbed.init(cid, lvIndex)
```

Or, send message to the frame in the following format:
```js
window.postMessage({
  type: "nikochanEmbed",
  action: "init",
  args: [cid, lvIndex],
});
```

See {@link NikochanEmbedCommands} for available commands.

## Web → Host

Messages are sent to `window` and `window.parent` in the following format.
```js
{
  type: "nikochanEmbed",
  handler: "onJudge",
  data: { noteId, judge, ...}, // NikochanEmbedEvents.onJudge type
}
```

Receive message from the frame:
```js
window.addEventListener("message", (payload) => {
  if (payload && typeof payload === "object" && payload.type === "nikochanEmbed") {
    const data = payload.data;
    switch (payload.handler) {
    case "onLoad":
      // ...
      break;
    case "onJudge":
      // ...
      break;

    }
  }
});
```

If `window.flutter_inappwebview.callHandler` (for [flutter_inappwebview](https://inappwebview.dev)) is defined, it will also be used to send messages to the host.
If there are other WebView platforms you would like us to support, please let us know by opening an issue or submitting a pull request.

See {@link NikochanEmbedEvents} for event data types.
