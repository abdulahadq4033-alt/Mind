import type { Metadata } from "next";
import { CommandCenter } from "@/components/command-center";

export const metadata: Metadata = {
  title: "Command Center — Mind",
};

export default function CommandCenterPage() {
  return <CommandCenter view="home" />;
}
