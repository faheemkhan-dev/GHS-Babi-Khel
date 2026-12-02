/**
 * Kept as a compatibility export for existing imports. The BISE slip must
 * never be rebuilt or redesigned locally: callers should pass the searched
 * board row so the proxy can return the original PrintRollNo.php document.
 */
export { downloadBisepSlipPdf } from "@/hooks/useBisepSlip";
