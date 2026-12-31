"use client";

import clsx from "clsx/lite";
import Link from "next/link.js";
import { useElectronDetector, useStandaloneDetector } from "./pwaInstall";

interface Props {
  className?: string;
  style?: object;
}
/**
 * このTitleコンポーネントはサイズを変えられない。サイズを変えたいときはscaleで変える。
 * 横方向は中央揃え、縦方向は下揃えになる(heightを指定すると上のマージンが変わる)
 * 仕様を変えると既存のレイアウトが崩れそうで触りたくない。
 */
export default function Title(props: Props) {
  /*
  const [nikochanPhase, setNikochanPhase] = useState<number>(
    props.anim ? 0 : 2
  );
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [nikochanPhaseNext, setNikochanPhaseNext] = useState<number>(
    props.anim ? 0 : 2
  );
  useEffect(() => {
    const i = requestAnimationFrame(() => setNikochanPhase(nikochanPhaseNext));
    return () => {
      cancelAnimationFrame(i);
    };
  }, [nikochanPhaseNext]);
  useEffect(() => {
    if (nikochanPhase === 0) {
      setNikochanPhaseNext(1);
      setTimeout(
        () =>
          requestAnimationFrame(() => {
            setNikochanPhase(2);
            setNikochanPhaseNext(2);
            setBarFlash(true);
          }),
        300
      );
    }
  }, [nikochanPhase]);
  */

  return (
    <div className={clsx("fn-title", props.className)} style={props.style}>
      {/*<TargetLine
        // barFlash={barFlash ? "100% - 1.75rem" : undefined}
        flashPosToPixel={() => undefined}
        left={0}
        right={0}
        bottom="2.2rem"
      />*/}
      <div
        className="fn-target-line fn-flash"
        style={{ left: 0, right: 0, bottom: "2.2rem" }}
      />
      <h1>Falling Nikochan</h1>
      <img
        className={clsx(
          "phase-2"
          // nikochanPhase === 0 && "phase-0",
          // nikochanPhase === 1 && "phase-1",
          // nikochanPhase === 2 && "phase-2"
        )}
        src={
          process.env.ASSET_PREFIX +
          `/assets/nikochan1.svg` +
          // `/assets/nikochan${[0, 0, 1][nikochanPhase]}.svg` +
          process.env.ASSET_QUERY_NIKOCHAN
        }
      />
      <span className="fn-title-diag" />
    </div>
  );
}

export function TitleAsLink(props: { className: string; locale: string }) {
  const standalone = useStandaloneDetector();
  const isElectron = useElectronDetector();
  return (
    <Link
      href={
        standalone || isElectron
          ? `/${props.locale}/standalone`
          : `/${props.locale}`
      }
      className={clsx("fn-title-main fn-link-1", props.className)}
      prefetch={process.env.PREFETCH as "auto"}
    >
      <Title />
    </Link>
  );
}
