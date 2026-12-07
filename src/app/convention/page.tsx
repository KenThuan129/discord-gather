import type { Metadata } from "next";
import Office from "@/components/Office";

export const metadata: Metadata = { title: "Game Convention · Discord Gather" };

export default function ConventionPage() {
  return <Office theme="convention" />;
}
