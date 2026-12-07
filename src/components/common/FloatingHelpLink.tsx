"use client";

import { CircleHelp } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Button } from "@/components/ui/button";

import styles from "./floating-help-link.module.css";

export function FloatingHelpLink() {
  const href = usePathname() === "/guide" ? "#guide-contents" : "/guide";

  return (
    <Button asChild variant="outline" size="lg" className={`${styles.link} rounded-full shadow-md`}>
      <Link href={href} aria-label="도움말 — MOA 시작 가이드">
        <CircleHelp aria-hidden="true" />
        도움말
      </Link>
    </Button>
  );
}
