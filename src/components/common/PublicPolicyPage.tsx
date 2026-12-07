import Link from "next/link";

export function PublicPolicyPage({ title }: { title: string }) {
  return (
    <main className="mx-auto min-h-dvh max-w-3xl px-5 py-12 sm:px-8">
      <Link href="/login" className="text-primary text-sm font-medium hover:underline">로그인으로 돌아가기</Link>
      <h1 className="mt-6 text-3xl font-bold">{title}</h1>
      <p className="text-muted-foreground mt-4 text-sm">공개를 준비하고 있습니다.</p>
    </main>
  );
}
