// src/components/admissions/AdmissionBackBar.tsx — the small pill back button
// at the top of every admission step (GHSS Ghallanai AdmissionBackBar,
// ported 1:1). Renders nothing when there is nothing to go back to.
// ═══════════════════════════════════════════════════════════════════════════

import { useNavigate } from "react-router-dom";
import { ChevronLeft } from "lucide-react";

export default function AdmissionBackBar({
  to = "/admission",
  label = "Back to Admission",
}: {
  to?: string;
  label?: string;
}) {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() => navigate(to)}
      className="inline-flex h-8 items-center gap-1 rounded-none border-[1.5px] border-foreground bg-white px-3 text-xs font-bold text-[#232323] shadow-[0_2px_0_hsl(var(--foreground))] transition-all hover:bg-[#f5f5f5] active:translate-y-[1px] active:shadow-none"
    >
      <ChevronLeft className="h-3.5 w-3.5" />
      {label}
    </button>
  );
}
