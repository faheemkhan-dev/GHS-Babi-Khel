// src/components/admissions/AdmButton.tsx — the one button used across the
// whole Admission flow. Wraps the shared <Button> so every admission button is
// a sharp-cornered rectangle with a thin black border and a small black
// shadow: orange for the main action, white for everything else.
// Drop-in replacement: `import { AdmButton as Button } from ...`.
import * as React from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const INK = "shadow-[0_2px_0_hsl(var(--foreground))] hover:shadow-[0_2px_0_hsl(var(--foreground))] hover:translate-y-0 active:translate-y-[1px] active:shadow-none";

const AdmButton = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = "default", className, ...props }, ref) => {
    let v: ButtonProps["variant"] = "gold";
    let look = `font-bold text-gold-ink ${INK}`;
    if (variant === "outline" || variant === "secondary") {
      v = "outline";
      look = `font-bold bg-white text-[#232323] hover:bg-[#f5f5f5] ${INK}`;
    } else if (variant === "destructive") {
      v = "outline";
      look = `font-bold bg-[#D93025] text-white hover:bg-[#c02a20] ${INK}`;
    } else if (variant === "ghost" || variant === "link") {
      v = variant;
      look = "font-semibold text-[#232323]";
    }
    // "rounded-none" comes LAST so no caller class can bring the curve back.
    return <Button ref={ref} variant={v} className={cn(look, className, "rounded-none")} {...props} />;
  },
);
AdmButton.displayName = "AdmButton";

export { AdmButton };
export default AdmButton;
