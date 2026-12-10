import { Skeleton } from "@/components/ui/skeleton";

/**
 * The generic page body placeholder. No title bones: the frame shows the
 * leaf's real title above it (or the page its own), so bones there drew a
 * second, fake head under the real one.
 */
export function PageSkeleton() {
  return (
    <div className="space-y-4" aria-hidden="true">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Skeleton className="h-28 rounded-lg" />
        <Skeleton className="h-28 rounded-lg" />
        <Skeleton className="h-28 rounded-lg" />
      </div>
      <Skeleton className="h-64 rounded-lg" />
    </div>
  );
}
