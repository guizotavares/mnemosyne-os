import type { ComponentProps, ReactNode } from "react";
import { UiIcon } from "./UiIcon";

export function Accordion({ label, icon, children, className = "" }: {
  label: ReactNode;
  icon?: ComponentProps<typeof UiIcon>["name"];
  children: ReactNode;
  className?: string;
}) {
  return <details className={`ui-accordion ${className}`.trim()}>
    <summary className="ui-accordion-trigger">
      {icon && <UiIcon name={icon} />}
      <span>{label}</span>
      <UiIcon name="chevron" className="ui-accordion-chevron" />
    </summary>
    <div className="ui-accordion-content">{children}</div>
  </details>;
}
