import type { Metadata } from "next";
import { CommandCenter } from "@/components/command-center";

export const metadata: Metadata = {
  title: "Integrations — Mind",
};

export default function IntegrationsPage() {
  return <CommandCenter view="integrations" />;
}
