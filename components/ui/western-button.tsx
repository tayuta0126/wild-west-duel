"use client";

import { motion } from "framer-motion";
import type { LucideIcon } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";
import clsx from "clsx";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary";
  icon?: LucideIcon;
};

export function WesternButton({
  children,
  className,
  variant = "primary",
  icon: Icon,
  disabled,
  ...props
}: Props) {
  return (
    <motion.button
      type="button"
      whileHover={disabled ? undefined : { y: -2 }}
      whileTap={disabled ? undefined : { scale: 0.98 }}
      className={clsx("western-button", `western-button-${variant}`, className)}
      disabled={disabled}
      {...props}
    >
      {Icon && <Icon size={20} />}
      <span>{children}</span>
    </motion.button>
  );
}
