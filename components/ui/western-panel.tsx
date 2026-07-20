import clsx from "clsx";
import type { HTMLAttributes } from "react";

export function WesternPanel({ className, children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={clsx("western-panel", className)} {...props}>
      {children}
    </div>
  );
}
