import type { Metadata } from "next";
import { CommandCenter } from "@/components/command-center";

export const metadata: Metadata = {
  title: "Settings — Mind",
};

export default function SettingsPage() {
  return <CommandCenter view="settings" />;
}
