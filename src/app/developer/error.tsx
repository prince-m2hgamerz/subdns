"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/state";

export default function DeveloperError({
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
    <ErrorState
      title="Unable to load developer view"
      description="Something went wrong while loading this developer section."
      action={
        <Button variant="primary" size="md" onClick={reset}>
          Try again
        </Button>
      }
    />
  );
}
