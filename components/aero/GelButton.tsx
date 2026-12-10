import type { ButtonHTMLAttributes, ReactNode } from "react";

type Tone = "aqua" | "emerald" | "coral" | "silver";

interface GelButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: Tone;
  size?: "md" | "sm" | "icon";
  icon?: ReactNode;
}

const toneClass: Record<Tone, string> = {
  aqua: "",
  emerald: "gel-emerald",
  coral: "gel-coral",
  silver: "gel-silver",
};

/** Pill-shaped glossy gel button with the classic split-half highlight. */
export function GelButton({ tone = "aqua", size = "md", icon, children, className = "", type = "button", ...rest }: GelButtonProps) {
  const sizeClass = size === "sm" ? "gel-sm" : size === "icon" ? "gel-icon" : "";
  return (
    <button type={type} className={`gel ${toneClass[tone]} ${sizeClass} ${className}`} {...rest}>
      {icon && <span className="flex shrink-0 items-center">{icon}</span>}
      {children !== undefined && children !== null && <span>{children}</span>}
    </button>
  );
}
