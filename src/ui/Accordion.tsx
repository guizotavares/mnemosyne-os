import type { ComponentProps, ReactNode } from "react";
import { UiIcon } from "./UiIcon";

export function Accordion({ label, icon, children }: {
  label: string;
  icon: ComponentProps<typeof UiIcon>["name"];
  children: ReactNode;
}) {
  return <details className="ui-accordion">
    <summary className="ui-accordion-trigger">
      <UiIcon name={icon} />
      <span>{label}</span>
      <UiIcon name="chevron" className="ui-accordion-chevron" />
    </summary>
    <div className="ui-accordion-content">{children}</div>
  </details>;
}
