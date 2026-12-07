"use client";

import { CircleHelp } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { getFeedbackFormUrl } from "@/lib/feedback";

import styles from "./floating-help-link.module.css";

export function FloatingHelpLink() {
  const href = usePathname() === "/guide" ? "#guide-contents" : "/guide";
  const feedbackUrl = getFeedbackFormUrl();

  if (feedbackUrl) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="lg" className={`${styles.link} rounded-full shadow-md`}>
            <CircleHelp aria-hidden="true" />
            도움말
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="end">
          <DropdownMenuItem asChild><Link href={href}>MOA 시작 가이드</Link></DropdownMenuItem>
          <DropdownMenuItem asChild><a href={feedbackUrl} target="_blank" rel="noopener noreferrer">의견 보내기</a></DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <Button asChild variant="outline" size="lg" className={`${styles.link} rounded-full shadow-md`}>
      <Link href={href} aria-label="도움말 — MOA 시작 가이드">
        <CircleHelp aria-hidden="true" />
        도움말
      </Link>
    </Button>
  );
}
