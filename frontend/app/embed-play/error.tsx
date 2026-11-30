"use client";

import { useEffect } from "react";
import { notifyHost, useCommandHandler } from "./bridge";

interface ErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}
export default function ClientErrorPage(props: ErrorProps) {
  useEffect(() => {
    try {
      notifyHost("onError", String(props.error));
    } catch (e) {
      console.error(
        `Cound not notify error to the host: ${e}\n(Original error: ${props.error})`
      );
    }
  }, [props.error]);
  useCommandHandler(undefined);
  return null;
}
