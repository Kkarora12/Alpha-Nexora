import { ReactNode } from "react";
import clsx from "clsx";

export default function GlassCard({
  children,
  className,
  glow = false,
}: {
  children: ReactNode;
  className?: string;
  glow?: boolean;
}) {
  return (
    <div className={clsx("glass rounded-xl", glow && "shadow-glow", className)}>
      {children}
    </div>
  );
}
