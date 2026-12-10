"use client";

import type { ReactNode } from "react";
import { useRetro } from "../retro/HelpTopicsFrame";

interface WindowProps {
  title: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
}

/** Frosted Aero glass window — or a Win9x group box when nested in a Help Topics frame. */
export function Window({ title, icon, actions, children, className = "", bodyClassName = "", id }: WindowProps) {
  const retro = useRetro();
  const headingId = id ? `${id}-title` : undefined;

  if (retro) {
    return (
      <section className={`w9x-group ${className}`} aria-labelledby={headingId}>
        <div className="w9x-legend bg-white">
          {icon}
          <h2 id={headingId}>{title}</h2>
        </div>
        {actions && <div className="mb-3 flex flex-wrap items-center justify-end gap-2">{actions}</div>}
        <div className={bodyClassName}>{children}</div>
      </section>
    );
  }

  return (
    <section className={`glass window-in ${className}`} aria-labelledby={headingId}>
      <header className="window-titlebar">
        {icon && <span className="flex shrink-0 items-center">{icon}</span>}
        <h2 id={headingId} className="window-title min-w-0 flex-1 truncate text-[0.95rem]">
          {title}
        </h2>
        {actions && <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">{actions}</div>}
      </header>
      <div className={`p-4 sm:p-5 ${bodyClassName}`}>{children}</div>
    </section>
  );
}
