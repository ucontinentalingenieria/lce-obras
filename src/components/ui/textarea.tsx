import * as React from "react"

import { cn } from "@/lib/utils"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  /* Regla del sistema: todo Textarea con `value` es controlado de por vida.
     Si un dato llega undefined, se coerce a "" (React #16). */
  const conValor = "value" in props;
  const { value, ...resto } = props;
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:bg-input/30 flex field-sizing-content min-h-24 max-h-72 resize-y leading-relaxed w-full rounded-md border bg-transparent px-3 py-2 text-base shadow-xs transition-[color,box-shadow] outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        className
      )}
      {...resto}
      {...(conValor ? { value: value ?? "" } : null)}
    />
  )
}

export { Textarea }
