import type { SecurityFinding } from "@/lib/opensource/types";

/* ------------------------------------------------------------------ */
/* Static security notes. These are review prompts, never a claim      */
/* that code is safe. No repository code is executed.                  */
/* ------------------------------------------------------------------ */

const SENSITIVE_BASENAMES: Array<{ re: RegExp; title: string; detail: string }> = [
  {
    re: /^\.env(\.[a-z0-9_-]+)?$/i,
    title: "Environment file in repository",
    detail: "Environment files can hold secrets. Check the values before reuse.",
  },
  {
    re: /\.(pem|key|p12|pfx|keystore|jks)$/i,
    title: "Key or certificate file",
    detail: "Private keys and certificates must not be copied into a new project without review.",
  },
  {
    re: /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
    title: "SSH key file",
    detail: "SSH private keys must never be copied into a project.",
  },
  {
    re: /^(credentials|secrets?|service[-_]?account)[^/]*\.(json|ya?ml|txt|ini)$/i,
    title: "Possible credentials file",
    detail: "This file name suggests stored credentials. Inspect it before reuse.",
  },
  {
    re: /^(\.npmrc|\.pypirc|\.netrc)$/i,
    title: "Package or network credential file",
    detail: "These files can contain registry or network tokens.",
  },
];

const PATTERN_RULES: Array<{
  id: string;
  re: RegExp;
  severity: SecurityFinding["severity"];
  title: string;
  detail: string;
}> = [
  {
    id: "private-key",
    re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/,
    severity: "high",
    title: "Private key block in source",
    detail: "A private key block appears in this file. Do not reuse this file as-is.",
  },
  {
    id: "tls-verify-off",
    re: /(?:rejectUnauthorized\s*:\s*false|verify\s*=\s*False|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0)/,
    severity: "high",
    title: "TLS certificate verification disabled",
    detail: "This code disables TLS verification. Review it before reuse.",
  },
  {
    id: "possible-secret",
    re: /(?:api[_-]?key|secret|password|passwd|access[_-]?token|auth[_-]?token)\s*[:=]\s*['"][^'"\s]{10,}['"]/i,
    severity: "medium",
    title: "Possible hardcoded credential",
    detail: "A literal value is assigned to a credential-like name. The value is not shown here.",
  },
  {
    id: "dynamic-eval",
    re: /\beval\s*\(|\bnew Function\s*\(/,
    severity: "medium",
    title: "Dynamic code evaluation",
    detail: "eval or new Function can run arbitrary code. Review the input source.",
  },
  {
    id: "child-process",
    re: /\bchild_process\b|\bexecSync\s*\(|\bspawnSync\s*\(/,
    severity: "medium",
    title: "Starts child processes",
    detail: "This code can start local processes. Check commands and input handling.",
  },
  {
    id: "shell-exec",
    re: /\bos\.system\s*\(|subprocess\.(?:run|call|Popen|check_output)\s*\(|shell\s*=\s*True/,
    severity: "medium",
    title: "Shell command execution",
    detail: "Shell execution can be unsafe with untrusted input. Review before reuse.",
  },
  {
    id: "pickle",
    re: /\bpickle\.loads?\s*\(/,
    severity: "medium",
    title: "Unsafe deserialization",
    detail: "pickle can execute code when loading crafted data.",
  },
  {
    id: "raw-html",
    re: /\bdangerouslySetInnerHTML\b|\bv-html\s*=/,
    severity: "low",
    title: "Raw HTML injection point",
    detail: "Check how the inserted HTML is sanitized.",
  },
];

function basename(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

export function collectSecurityFindings(input: {
  allPaths: string[];
  analyzedFiles: Array<{ path: string; text: string }>;
  npmScripts: Array<{ path: string; name: string; command: string }>;
}): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  const seen = new Set<string>();

  const push = (finding: SecurityFinding) => {
    const key = `${finding.category}:${finding.title}:${finding.path ?? ""}:${finding.line ?? ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(finding);
  };

  /* Sensitive file names across the whole snapshot (not only analyzed files). */
  for (const path of input.allPaths) {
    if (findings.length >= 14) break;
    const base = basename(path);
    if (base === ".env.example" || base === ".env.sample" || base === ".env.template") continue;
    for (const rule of SENSITIVE_BASENAMES) {
      if (rule.re.test(base)) {
        push({
          id: `sensitive:${path}`,
          severity: base.startsWith(".env") ? "medium" : "high",
          category: "sensitive-file",
          title: rule.title,
          path,
          detail: rule.detail,
        });
        break;
      }
    }
  }

  /* Package scripts that fetch and pipe to a shell. */
  for (const script of input.npmScripts) {
    if (/\b(curl|wget)\b[^\n|]*\|\s*(sh|bash|zsh|node)\b/i.test(script.command)) {
      push({
        id: `script:${script.path}:${script.name}`,
        severity: "medium",
        category: "script",
        title: `Script "${script.name}" pipes a download into a shell`,
        path: script.path,
        detail: "Mind never runs repository scripts. Review this script before you run it yourself.",
      });
    }
  }

  /* Pattern checks on analyzed source files. */
  for (const file of input.analyzedFiles) {
    if (findings.length >= 30) break;
    if (file.text.length > 200_000) continue;
    const lines = file.text.split("\n");
    const matched = new Set<string>();
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      if (line.length > 600) continue;
      for (const rule of PATTERN_RULES) {
        if (matched.has(rule.id)) continue;
        if (rule.re.test(line)) {
          matched.add(rule.id);
          push({
            id: `pattern:${rule.id}:${file.path}:${index + 1}`,
            severity: rule.severity,
            category: "pattern",
            title: rule.title,
            path: file.path,
            line: index + 1,
            detail: rule.detail,
          });
        }
      }
    }
  }

  const order: Record<SecurityFinding["severity"], number> = {
    high: 0,
    medium: 1,
    low: 2,
    info: 3,
  };
  return findings.sort((a, b) => order[a.severity] - order[b.severity]).slice(0, 30);
}
