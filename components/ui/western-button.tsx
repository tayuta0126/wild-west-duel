"use client";

import { motion, type HTMLMotionProps } from "framer-motion";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import clsx from "clsx";

type Props = Omit<HTMLMotionProps<"button">, "children"> & {
  children?: ReactNode;
  variant?: "primary" | "secondary";
  icon?: LucideIcon;
};

export function WesternButton({
  children,
  className,
  variant = "primary",
  icon: Icon,
  disabled,
  type = "button",
  ...props
}: Props) {
  return (
    <motion.button
      type={type}
      whileHover={disabled ? undefined : { y: -2 }}
      whileTap={disabled ? undefined : { scale: 0.98 }}
      className={clsx("western-button", `western-button-${variant}`, className)}
      disabled={disabled}
      {...props}
    >
      {Icon && <Icon size={20} aria-hidden="true" />}
      <span>{children}</span>
    </motion.button>
  );
}
