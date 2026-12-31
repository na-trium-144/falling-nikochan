"use client";

import clsx from "clsx/lite";
import Edit from "@icon-park/react/lib/icons/Edit";
import Home from "@icon-park/react/lib/icons/Home";
import More from "@icon-park/react/lib/icons/More";
import Search from "@icon-park/react/lib/icons/Search";
import { useTheme } from "./theme.js";
import { useTranslations } from "next-intl";
import {
  LinkWithReview,
  useElectronDetector,
  useStandaloneDetector,
} from "./pwaInstall.jsx";
import { ButtonHighlight } from "./button.jsx";
import { LastVisitedIndicator } from "./version.js";

export type TabKeys = "top" | "play" | "edit" | "policies" | "links" | null;
const mobileTabTitleKeys = ["top", "play", "edit", "links"] as const;

interface MobileProps {
  fixed?: boolean;
  locale: string;
  tabKey: TabKeys;
}
export function MobileFooter(props: MobileProps) {
  const tm = useTranslations("main");
  const themeState = useTheme();

  const iconFill = themeState.isDark
    ? ["#d6d3d1" /*stone-300*/, "#a6a09b" /*stone-400*/]
    : ["#1d293d" /*slate-800*/, "#62748e" /*slate-500*/];

  const standalone = useStandaloneDetector();
  const isElectron = useElectronDetector();
  const tabURLs = {
    play: "/main/play",
    edit: "/main/edit",
    policies: "/main/policies",
    links: "/main/links",
    top: standalone || isElectron ? "/standalone" : "/",
  } as const;

  return (
    <>
      {props.fixed && <div className="fn-mf-blur no-pc" />}
      <footer
        className={clsx("fn-mobile-footer no-pc", props.fixed && "fn-mf-fixed")}
      >
        {mobileTabTitleKeys.map((key, i) => (
          <LinkWithReview
            key={i}
            className={clsx(
              "fn-mf-item",
              props.tabKey !== "top" && "rounded-t-none",
              props.tabKey === key && "fg-bright",
              props.tabKey === key && props.tabKey !== "top"
                ? "fn-flat-button fn-plain fn-selected"
                : "fn-flat-button fn-sky"
            )}
            href={`/${props.locale}${tabURLs[key]}`}
          >
            <span
              className={clsx(
                "fn-glass-1",
                props.tabKey !== "top" && "border-t-0"
              )}
            />
            <span
              className={clsx(
                "fn-glass-2",
                props.tabKey !== "top" && "border-t-0"
              )}
            />
            <ButtonHighlight />
            {i === 0 ? (
              <Home
                theme={props.tabKey === key ? "two-tone" : "outline"}
                fill={props.tabKey === key ? iconFill : iconFill[0]}
              />
            ) : i === 1 ? (
              <Search
                theme={props.tabKey === key ? "two-tone" : "outline"}
                fill={props.tabKey === key ? iconFill : iconFill[0]}
              />
            ) : i === 2 ? (
              <Edit
                theme={props.tabKey === key ? "two-tone" : "outline"}
                fill={props.tabKey === key ? iconFill : iconFill[0]}
              />
            ) : (
              <div className="relative">
                <More
                  theme={props.tabKey === key ? "two-tone" : "outline"}
                  fill={props.tabKey === key ? iconFill : iconFill[0]}
                />
                <LastVisitedIndicator
                  style={{ top: "-0.1rem", right: "-0.5rem" }}
                />
              </div>
            )}
            <span className="text-xs">{tm(key + ".titleShort")}</span>
          </LinkWithReview>
        ))}
      </footer>
    </>
  );
}
