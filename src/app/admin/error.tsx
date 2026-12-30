"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/state";

export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Admin error:", error);
  }, [error]);

  return (
    <ErrorState
      title="Unable to load admin view"
      description="An unexpected error occurred while loading administration data."
      action={
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button variant="primary" size="sm" onClick={reset}>
            Try again
          </Button>
          <Link href="/admin" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Admin overview
          </Link>
        </div>
      }
    />
  );
}
