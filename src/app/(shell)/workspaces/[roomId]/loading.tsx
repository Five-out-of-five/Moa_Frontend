import { PageLoading } from "@/components/common/PageLoading";
import { Skeleton } from "@/components/ui/skeleton";

export default function DashboardLoading() {
  return (
    <PageLoading label="대시보드를 불러오는 중입니다.">
      <div aria-hidden="true" className="space-y-4">
        <Skeleton className="h-10 w-48 motion-reduce:animate-none" />
        <Skeleton className="h-56 w-full motion-reduce:animate-none" />
        <Skeleton className="h-48 w-full motion-reduce:animate-none" />
      </div>
    </PageLoading>
  );
}
