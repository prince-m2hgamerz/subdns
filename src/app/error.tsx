"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/state";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-md">
        <ErrorState
          title="Something went wrong"
          description="An unexpected error occurred while rendering this page."
          action={
            <div className="flex items-center justify-center gap-3">
              <Button variant="primary" size="md" onClick={reset}>
                Try again
              </Button>
              <Link href="/">
                <Button variant="secondary" size="md">
                  Back to Home
                </Button>
              </Link>
            </div>
          }
        />
      </div>
    </div>
  );
}
