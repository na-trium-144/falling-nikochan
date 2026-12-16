import { initMetadata } from "@/metadata.js";
import themeInitScript from "@/common/themeInit.js?raw";

export async function generateMetadata() {
  return initMetadata(null, null, "", "");
}

export default function BlankPage() {
  return (
    <html>
      <body className="fn-body" suppressHydrationWarning>
        <script
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html: themeInitScript.replace(/\s+/g, " "),
          }}
        />
        <div className="fn-fallback-bg" />
        <div className="fn-ios-dummy-block fn-ios-dummy-block-top" />
        <div className="fn-ios-dummy-block fn-ios-dummy-block-bottom" />
      </body>
    </html>
  );
}
