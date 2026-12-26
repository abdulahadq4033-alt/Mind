"use client";

import { useState } from "react";
import { MotionConfig } from "motion/react";
import { AccessDialog } from "@/components/access-dialog";
import { BrandPreloader } from "@/components/brand-preloader";
import { ContextGraphSection } from "@/components/context-graph-section";
import { FinalCta } from "@/components/final-cta";
import { HandoffSection } from "@/components/handoff-section";
import { Hero } from "@/components/hero";
import { MethodSection } from "@/components/method-section";
import { ProblemSection } from "@/components/problem-section";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { WorkspaceSection } from "@/components/workspace-section";

export function LandingPage() {
  const [accessOpen, setAccessOpen] = useState(false);
  const openAccess = () => setAccessOpen(true);

  return (
    <MotionConfig reducedMotion="user">
      <BrandPreloader />
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <div className="site-frame" id="top">
        <SiteHeader onGetStarted={openAccess} />
        <main id="main">
          <Hero onGetStarted={openAccess} />
          <ProblemSection />
          <MethodSection />
          <WorkspaceSection />
          <ContextGraphSection />
          <HandoffSection onGetStarted={openAccess} />
          <FinalCta onGetStarted={openAccess} />
        </main>
        <SiteFooter />
      </div>
      <AccessDialog open={accessOpen} onOpenChange={setAccessOpen} />
    </MotionConfig>
  );
}
