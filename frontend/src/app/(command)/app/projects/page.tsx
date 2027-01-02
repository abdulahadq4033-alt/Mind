import type { Metadata } from "next";
import { CommandCenter } from "@/components/command-center";

export const metadata: Metadata = {
  title: "Projects — Mind",
};

export default function ProjectsPage() {
  return <CommandCenter view="projects" />;
}
