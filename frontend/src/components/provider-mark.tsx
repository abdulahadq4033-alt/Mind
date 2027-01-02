import type { IntegrationProviderId } from "@/lib/integrations";

/**
 * Simple monochrome marks for each provider. They stay inside Mind's design
 * system and need no external image requests.
 */
export function ProviderMark({
  providerId,
  size = 22,
}: {
  providerId: IntegrationProviderId;
  size?: number;
}) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 20 20",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    focusable: false as const,
  };

  switch (providerId) {
    case "supabase":
      return (
        <svg {...common}>
          <path
            d="M10.6 2.5 4.2 11.1h4.1l-1 6.4 6.5-8.7h-4.2z"
            fill="currentColor"
            stroke="none"
          />
        </svg>
      );
    case "openai":
      return (
        <svg {...common}>
          <path d="M10 2.7 16.3 6.3v7.4L10 17.3 3.7 13.7V6.3z" />
          <path d="M10 2.7v5.1l5.4-3.1M16.3 6.3 11.9 8.8l4.4 2.5M16.3 13.7 11.9 11l-1.9 3.4M10 17.3v-5.1l-5.4 3.1M3.7 13.7l4.4-2.5-4.4-2.5M3.7 6.3 8.1 8.8 10 5.4" />
        </svg>
      );
    case "anthropic":
      return (
        <svg {...common}>
          <path d="M4.2 15.8 8.6 4.2h1.5l4.4 11.6M6.3 11.8h6.2M14.8 4.2 17 15.8" />
        </svg>
      );
    case "gemini":
      return (
        <svg {...common}>
          <path
            d="M10 2.2c.7 4.9 2.9 7.1 7.8 7.8-4.9.7-7.1 2.9-7.8 7.8-.7-4.9-2.9-7.1-7.8-7.8 4.9-.7 7.1-2.9 7.8-7.8Z"
            fill="currentColor"
            stroke="none"
          />
        </svg>
      );
    case "groq":
      return (
        <svg {...common}>
          <path d="M14.6 5.4A6 6 0 1 0 16 10H9.4M15.8 5.1v11.2a2.6 2.6 0 0 1-4.7 1.5" />
        </svg>
      );
    case "github":
      return (
        <svg {...common}>
          <path
            d="M10 2.6a7.4 7.4 0 0 0-2.3 14.4c.4.1.5-.1.5-.3v-1.4c-2.1.4-2.5-1-2.5-1-.3-.8-.8-1-.8-1-.7-.5.1-.5.1-.5.8.1 1.2.8 1.2.8.7 1.2 1.8.9 2.4.7.1-.5.3-.9.5-1.1-1.7-.2-3.4-.8-3.4-3.7 0-.8.3-1.5.7-2-.1-.2-.3-1 .1-2 0 0 .7-.2 2.1.7a7.2 7.2 0 0 1 3.9 0c1.4-.9 2.1-.7 2.1-.7.4 1 .2 1.8.1 2 .4.5.7 1.2.7 2 0 2.9-1.7 3.5-3.4 3.7.3.2.5.7.5 1.4v2c0 .2.1.4.5.3A7.4 7.4 0 0 0 10 2.6Z"
            fill="currentColor"
            stroke="none"
          />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <path d="M7 3.5H5.6A1.6 1.6 0 0 0 4 5.1v3.1L2.4 10 4 11.8v3.1a1.6 1.6 0 0 0 1.6 1.6H7M13 3.5h1.4A1.6 1.6 0 0 1 16 5.1v3.1l1.6 1.8L16 11.8v3.1a1.6 1.6 0 0 1-1.6 1.6H13M7.5 10h5" />
        </svg>
      );
  }
}
