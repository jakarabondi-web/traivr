import { Button } from "@/components/ui/button";
import type { CameraProblem } from "./camera";

const TEXT: Record<CameraProblem, [string, string]> = {
  denied: ["Camera access is off", "Allow the camera for this site in your browser settings, then try again."],
  missing: ["No camera found", "Open this page on your phone, or upload photos instead."],
  busy: ["The camera couldn't start", "Close other apps that are using it, then try again."],
};

export function CameraHelp({ problem, onRetry, onUpload }: { problem: CameraProblem; onRetry: () => void; onUpload: () => void }) {
  return (
    <div role="alert" className="space-y-3 rounded-xl border border-warning/50 bg-warning/10 p-5 text-sm">
      <p className="font-medium">{TEXT[problem][0]}</p>
      <p className="text-muted-foreground">{TEXT[problem][1]}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={onRetry}>Try again</Button>
        <Button type="button" variant="outline" onClick={onUpload}>Upload photos instead</Button>
      </div>
    </div>
  );
}
