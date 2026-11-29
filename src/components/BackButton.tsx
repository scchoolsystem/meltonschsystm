import { useRouter } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Goes back to wherever the user came from; falls back to `fallback`. Hidden when printing. */
export function BackButton({ fallback = "/dashboard", label = "Back" }: { fallback?: string; label?: string }) {
  const router = useRouter();
  const go = () => {
    if (typeof window !== "undefined" && window.history.length > 1) router.history.back();
    else router.navigate({ to: fallback as any });
  };
  return (
    <Button type="button" variant="ghost" size="sm" onClick={go} className="gap-1.5 print:hidden">
      <ArrowLeft className="w-4 h-4" /> {label}
    </Button>
  );
}
