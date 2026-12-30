import { LoadingState } from "@/components/ui/state";

export default function GlobalLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-md">
        <LoadingState label="Loading SubDNS..." rows={3} />
      </div>
    </div>
  );
}
