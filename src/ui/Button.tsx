import type { ComponentPropsWithoutRef } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "row";
type Props = ComponentPropsWithoutRef<"button"> & { variant?: Variant };

export function Button({ variant = "secondary", className = "", type = "button", ...props }: Props) {
  return <button {...props} type={type} className={`ui-button ui-button--${variant} ${className}`.trim()} />;
}
