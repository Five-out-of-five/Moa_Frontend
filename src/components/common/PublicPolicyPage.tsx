import Link from "next/link";
import type { ReactNode } from "react";

import { BETA_OPERATION_PERIOD } from "@/features/auth/consent-copy";

export function PublicPolicyPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto min-h-dvh max-w-3xl px-5 py-12 sm:px-8">
      <Link href="/login" className="text-primary text-sm font-medium hover:underline">로그인으로 돌아가기</Link>
      <h1 className="mt-6 text-3xl font-bold">{title}</h1>
      <p className="text-muted-foreground mt-3 text-sm">베타 운영 기간 · {BETA_OPERATION_PERIOD}</p>
      <article className="text-foreground mt-8 space-y-6 text-sm leading-relaxed break-keep [overflow-wrap:anywhere] [&_h2]:mb-3 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:mt-4 [&_h3]:mb-2 [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5 [&_li]:my-1 [&_li>ul]:mt-1 [&_section]:space-y-3">
        {children}
      </article>
    </main>
  );
}

export function PolicyTable({ columns, rows }: { columns: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="border-border w-full min-w-[22rem] border-collapse border text-left text-sm">
        <thead className="bg-muted">
          <tr>{columns.map((title) => <th key={title} scope="col" className="border-border border-b p-2 align-top">{title}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map(([label, ...cells], rowIndex) => (
            <tr key={rowIndex}>
              <th scope="row" className="border-border border-b p-2 align-top font-medium">{label}</th>
              {cells.map((cell, columnIndex) => <td key={columnIndex} className="border-border border-b p-2 align-top">{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
