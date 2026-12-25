import { ArrowUpRight } from "@/components/icons";
import { PixelMark } from "@/components/ui";

const FOOTER_LINKS = [
  { label: "The gap", href: "#problem" },
  { label: "Method", href: "#method" },
  { label: "Workspace", href: "#workspace" },
  { label: "Graph", href: "#graph" },
  { label: "Handoff", href: "#handoff" },
];

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="section-pad footer-main">
        <div className="footer-brand">
          <a className="brand" href="#top" aria-label="Mind, back to top">
            <PixelMark />
            <span className="brand-word">mind</span>
          </a>
          <p>Think in systems. Build with clarity.</p>
        </div>

        <nav className="footer-nav" aria-label="Footer">
          {FOOTER_LINKS.map((link) => (
            <a key={link.href} href={link.href}>
              {link.label}
            </a>
          ))}
        </nav>

        <a className="footer-top" href="#top">
          Back to top
          <ArrowUpRight />
        </a>
      </div>

      <div className="section-pad footer-bottom">
        <span>© 2026 Mind.</span>
        <span>A planning environment for people who build systems.</span>
        <span>PRIVATE PREVIEW / v0.1</span>
      </div>
    </footer>
  );
}
