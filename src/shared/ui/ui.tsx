import type { ComponentProps } from "react";

const focus =
  "cursor-pointer transition-[background-color,color,border-color,transform] duration-120 ease-out active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-strong disabled:cursor-default disabled:opacity-30 disabled:active:scale-100";
export const iconButtonClass = `inline-flex size-7.5 shrink-0 items-center justify-center bg-transparent text-muted hover:bg-hover hover:text-ink aria-pressed:bg-hover aria-pressed:text-ink ${focus}`;
const variants = {
  icon: iconButtonClass,
  primary: `inline-flex items-center justify-center gap-2 bg-primary px-3.5 py-2.5 text-xs font-medium text-on-primary hover:bg-primary-hover ${focus}`,
  secondary: `inline-flex items-center justify-center gap-2 bg-soft px-3.5 py-2.5 text-xs text-secondary hover:bg-selection ${focus}`,
  danger: `inline-flex items-center justify-center gap-2 bg-red-800 px-3.5 py-2.5 text-xs text-white hover:bg-red-900 ${focus}`,
  text: `bg-transparent p-0 text-xs underline underline-offset-3 ${focus}`,
  menu: `flex w-full items-center gap-2 px-2.5 py-2.5 text-left text-xs text-secondary hover:bg-subtle hover:text-ink ${focus}`,
  menuDanger: `flex w-full items-center gap-2 px-2.5 py-2.5 text-left text-xs text-danger hover:bg-danger-soft ${focus}`,
};

export function Button({
  variant = "secondary",
  className = "",
  type = "button",
  ...props
}: ComponentProps<"button"> & { variant?: keyof typeof variants }) {
  return (
    <button
      type={type}
      className={`${variants[variant]} ${className}`}
      {...props}
    />
  );
}

export function MenuItems({ className = "", ...props }: ComponentProps<"div">) {
  return (
    <div
      className={`motion-menu absolute top-9 right-0 z-20 w-50 border border-line bg-surface p-1 shadow-lg shadow-black/25 ${className}`}
      {...props}
    />
  );
}
