import type { ComponentPropsWithoutRef } from "react";

export function Select({ className = "", ...props }: ComponentPropsWithoutRef<"select">) {
  return <select {...props} className={`ui-select ${className}`.trim()} />;
}
