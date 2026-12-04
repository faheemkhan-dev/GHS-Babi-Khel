// src/lib/inkButton.ts
// One shared look for every admin button: small, thin professional rectangle —
// square corners, thin black border, flat (no shadow).
// Use:  <Button className={INK_BTN}>…</Button>   or   className={`${INK_BTN} w-full`}
// Later classes in the string win (the Button component merges them), so extra
// layout classes (w-full, flex-1, mt-3 …) can simply be appended.
//
// FLEX BASE: every constant starts with inline-flex/items-center/justify-center.
// The <Button> component already renders those, so for <Button> usage this is a
// no-op — but these constants are ALSO dropped onto plain <button>/<label>
// elements (popovers, chips, file-input labels). Without the flex base those
// elements rendered inline-block: icons sat on the text baseline instead of
// the vertical middle and text hugged the top edge of the fixed height — the
// "distracted" icons/buttons look. Appending a different justify-* (e.g.
// justify-between) still wins, same as with the Button component.

export const INK_BTN =
  "inline-flex items-center justify-center gap-1.5 h-8 whitespace-nowrap rounded-none border border-foreground bg-white px-3 text-[11.5px] font-bold text-black transition-all hover:bg-[#f5f5f5] hover:text-black active:translate-y-[1px] disabled:opacity-50";

/** Same shape for destructive actions (Delete, Reject …): red label, black frame. */
export const INK_BTN_DANGER =
  "inline-flex items-center justify-center gap-1.5 h-8 whitespace-nowrap rounded-none border border-foreground bg-white px-3 text-[11.5px] font-bold text-red-600 transition-all hover:bg-red-50 hover:text-red-700 active:translate-y-[1px] disabled:opacity-50";

/** Square icon-only button (pagination arrows, remove, save-tick …). */
export const INK_ICON = "w-8 shrink-0 px-0";

/* ── Toggle / chip buttons (class chips, semester pickers, tabs, Select All …) ──
   Compose:  `${INK_TOGGLE} ${active ? INK_TOGGLE_ON : INK_TOGGLE_OFF}`          */
export const INK_TOGGLE =
  "inline-flex items-center justify-center gap-1.5 h-8 whitespace-nowrap rounded-none border border-foreground px-3 text-[11.5px] font-bold transition-all active:translate-y-[1px]";
// Active chip = the school's tomato-red primary, white text — unmistakable
// "you are here" state (the old gold was too subtle next to white chips).
export const INK_TOGGLE_ON = "bg-primary text-primary-foreground";
export const INK_TOGGLE_OFF = "bg-white text-black hover:bg-[#f5f5f5]";
/** Selected state for destructive pickers (e.g. the bulk-delete dialog). */
export const INK_TOGGLE_ON_DANGER = "bg-red-600 text-white";

/* ── Radix TabsTrigger variant of the same chip (Manage Results, Merit List) ──
   Compose:  className={`${INK_TOGGLE} shrink-0 px-4 ${INK_TAB}`}            */
export const INK_TAB =
  "bg-white text-black hover:bg-[#f5f5f5] data-[state=active]:bg-primary data-[state=active]:text-primary-foreground";
