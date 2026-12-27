import type { Metadata } from "next";
import { CommandCenter } from "@/components/command-center";

export const metadata: Metadata = {
  title: "Templates — Mind",
};

export default function TemplatesPage() {
  return <CommandCenter view="templates" />;
}
