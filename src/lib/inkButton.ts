// src/lib/inkButton.ts
// One shared look for every admin button: small, thin professional rectangle —
// square corners, thin black border, thin black shadow along the bottom edge.
// Use:  <Button className={INK_BTN}>…</Button>   or   className={`${INK_BTN} w-full`}
// Later classes in the string win (the Button component merges them), so extra
// layout classes (w-full, flex-1, mt-3 …) can simply be appended.

export const INK_BTN =
  "h-8 gap-1.5 whitespace-nowrap rounded-none border border-foreground bg-white px-3 text-[11.5px] font-bold text-black shadow-[0_2px_0_hsl(var(--foreground))] transition-all hover:translate-y-0 hover:bg-[#f5f5f5] hover:text-black hover:shadow-[0_2px_0_hsl(var(--foreground))] active:translate-y-[1px] active:shadow-none disabled:opacity-50";

/** Same shape for destructive actions (Delete, Reject …): red label, black frame. */
export const INK_BTN_DANGER =
  "h-8 gap-1.5 whitespace-nowrap rounded-none border border-foreground bg-white px-3 text-[11.5px] font-bold text-red-600 shadow-[0_2px_0_hsl(var(--foreground))] transition-all hover:translate-y-0 hover:bg-red-50 hover:text-red-700 hover:shadow-[0_2px_0_hsl(var(--foreground))] active:translate-y-[1px] active:shadow-none disabled:opacity-50";

/** Square icon-only button (pagination arrows, remove, save-tick …). */
export const INK_ICON = "w-8 px-0";
