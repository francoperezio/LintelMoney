import type { AnchorHTMLAttributes } from "react";

/** Stands in for `next/link`: the video never navigates. */
export default function Link({ transitionTypes: _t, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { transitionTypes?: string[] }) {
  return <a {...rest} />;
}
