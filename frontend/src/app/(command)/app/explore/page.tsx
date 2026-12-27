import type { Metadata } from "next";
import { CommandCenter } from "@/components/command-center";

export const metadata: Metadata = {
  title: "Explore — Mind",
};

export default function ExplorePage() {
  return <CommandCenter view="explore" />;
}
