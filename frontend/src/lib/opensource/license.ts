import type { LicenseInfo, LicenseState } from "@/lib/opensource/types";

/* ------------------------------------------------------------------ */
/* License detection: SPDX from GitHub plus license text matching.     */
/* A missing license means "all rights reserved" by default.           */
/* ------------------------------------------------------------------ */

type LicenseRule = {
  spdx: string;
  name: string;
  state: LicenseState;
  attributionRequired: boolean;
  obligations: string[];
  reuse: string;
  test: (text: string) => boolean;
};

const RULES: LicenseRule[] = [
  {
    spdx: "AGPL-3.0",
    name: "GNU Affero General Public License v3.0",
    state: "additional-obligations",
    attributionRequired: true,
    obligations: [
      "Provide the source code of modified versions to network users.",
      "Keep copyright and license notices.",
      "Derivative works must use the same license (strong copyleft).",
    ],
    reuse: "Code reuse in a closed or network-facing product needs a license review before integration.",
    test: (t) => t.includes("gnu affero general public license"),
  },
  {
    spdx: "LGPL-3.0",
    name: "GNU Lesser General Public License v3.0",
    state: "additional-obligations",
    attributionRequired: true,
    obligations: [
      "Keep copyright and license notices.",
      "Modified library files must stay under the LGPL.",
      "Allow users to relink with a modified library version.",
    ],
    reuse: "Usable in separate modules, but changes to the library itself carry copyleft obligations. Review required.",
    test: (t) => t.includes("gnu lesser general public license") && !t.includes("version 2.1"),
  },
  {
    spdx: "LGPL-2.1",
    name: "GNU Lesser General Public License v2.1",
    state: "additional-obligations",
    attributionRequired: true,
    obligations: [
      "Keep copyright and license notices.",
      "Modified library files must stay under the LGPL.",
      "Allow users to relink with a modified library version.",
    ],
    reuse: "Usable in separate modules, but changes to the library itself carry copyleft obligations. Review required.",
    test: (t) => t.includes("gnu lesser general public license") && t.includes("version 2.1"),
  },
  {
    spdx: "GPL-3.0",
    name: "GNU General Public License v3.0",
    state: "additional-obligations",
    attributionRequired: true,
    obligations: [
      "Distributing a derivative work requires sharing its source under the GPL.",
      "Keep copyright and license notices.",
    ],
    reuse: "Strong copyleft. Review before reusing this code in a product that is not GPL-licensed.",
    test: (t) => t.includes("gnu general public license") && !t.includes("lesser") && !t.includes("affero"),
  },
  {
    spdx: "GPL-2.0",
    name: "GNU General Public License v2.0",
    state: "additional-obligations",
    attributionRequired: true,
    obligations: [
      "Distributing a derivative work requires sharing its source under the GPL.",
      "Keep copyright and license notices.",
    ],
    reuse: "Strong copyleft. Review before reusing this code in a product that is not GPL-licensed.",
    test: (t) => t.includes("gnu general public license") && t.includes("version 2"),
  },
  {
    spdx: "Apache-2.0",
    name: "Apache License 2.0",
    state: "additional-obligations",
    attributionRequired: true,
    obligations: [
      "Keep the license text and copyright notices.",
      "Preserve any NOTICE file contents.",
      "State significant changes to the files you reuse.",
      "Include the patent license terms.",
    ],
    reuse: "Permissive reuse is allowed. Keep notices, include the license, and mark modified files.",
    test: (t) => t.includes("apache license") && t.includes("version 2.0"),
  },
  {
    spdx: "MPL-2.0",
    name: "Mozilla Public License 2.0",
    state: "additional-obligations",
    attributionRequired: true,
    obligations: [
      "Keep copyright and license notices.",
      "Modified MPL-covered files must stay under the MPL.",
      "Share the source of modified MPL-covered files.",
    ],
    reuse: "File-level copyleft. Keep MPL files separate and review before modifying them.",
    test: (t) => t.includes("mozilla public license") && (t.includes("2.0") || t.includes("v. 2.0")),
  },
  {
    spdx: "Business Source License",
    name: "Business Source License",
    state: "review-required",
    attributionRequired: true,
    obligations: [
      "Usage restrictions apply until the change date.",
      "Review the license terms for commercial use.",
    ],
    reuse: "Not a standard open-source license. Review the terms before reuse.",
    test: (t) => t.includes("business source license"),
  },
  {
    spdx: "SSPL-1.0",
    name: "Server Side Public License 1.0",
    state: "review-required",
    attributionRequired: true,
    obligations: ["Offering the software as a service requires releasing related source."],
    reuse: "Not OSI-approved. Review before reuse.",
    test: (t) => t.includes("server side public license"),
  },
  {
    spdx: "MIT",
    name: "MIT License",
    state: "attribution-required",
    attributionRequired: true,
    obligations: [
      "Keep the copyright notice and permission notice in all copies or substantial portions.",
    ],
    reuse: "Permissive reuse is allowed with attribution. Include the license text and copyright line.",
    test: (t) =>
      t.includes("permission is hereby granted, free of charge") &&
      t.includes("without restriction"),
  },
  {
    spdx: "BSD-3-Clause",
    name: "BSD 3-Clause License",
    state: "attribution-required",
    attributionRequired: true,
    obligations: [
      "Keep the copyright notice and license text.",
      "Do not use the project name to endorse derived products without permission.",
    ],
    reuse: "Permissive reuse is allowed with attribution. Include the license text and copyright line.",
    test: (t) =>
      t.includes("redistribution and use in source and binary forms") &&
      t.includes("neither the name of"),
  },
  {
    spdx: "BSD-2-Clause",
    name: "BSD 2-Clause License",
    state: "attribution-required",
    attributionRequired: true,
    obligations: ["Keep the copyright notice and license text."],
    reuse: "Permissive reuse is allowed with attribution. Include the license text and copyright line.",
    test: (t) => t.includes("redistribution and use in source and binary forms"),
  },
  {
    spdx: "ISC",
    name: "ISC License",
    state: "attribution-required",
    attributionRequired: true,
    obligations: ["Keep the copyright notice and permission notice."],
    reuse: "Permissive reuse is allowed with attribution. Include the license text and copyright line.",
    test: (t) => t.includes("permission to use, copy, modify, and/or distribute"),
  },
  {
    spdx: "Unlicense",
    name: "The Unlicense",
    state: "identified",
    attributionRequired: false,
    obligations: ["No attribution required. Keep the notice for reference."],
    reuse: "Public-domain dedication. Reuse is allowed without attribution.",
    test: (t) => t.includes("free and unencumbered software released into the public domain"),
  },
  {
    spdx: "CC0-1.0",
    name: "Creative Commons Zero 1.0",
    state: "identified",
    attributionRequired: false,
    obligations: ["No attribution required."],
    reuse: "Public-domain dedication. Reuse is allowed without attribution.",
    test: (t) => t.includes("cc0 1.0 universal") || t.includes("creative commons legal code"),
  },
  {
    spdx: "0BSD",
    name: "BSD Zero Clause License",
    state: "identified",
    attributionRequired: false,
    obligations: ["No attribution required."],
    reuse: "Permissive reuse is allowed without attribution.",
    test: (t) => t.includes("permission to use, copy, modify, and/or distribute") && !t.includes("copyright notice"),
  },
];

export function classifyLicenseText(
  text: string,
): LicenseRule | null {
  const normalized = text.toLowerCase().replace(/\s+/g, " ");
  /* Skip the shortest matches first: rules are ordered from restrictive to permissive. */
  for (const rule of RULES) {
    if (rule.test(normalized)) return rule;
  }
  return null;
}

const ATTRIBUTION_STATES = new Set<LicenseState>([
  "attribution-required",
  "additional-obligations",
  "review-required",
]);

export function detectLicense(input: {
  filePath: string | null;
  text: string;
  githubSpdx: string | null;
  githubName: string | null;
}): LicenseInfo {
  const notices: string[] = [];
  if (input.text) {
    const matches = input.text.match(/copyright\s+(?:\(c\)|©)?\s*(?:\d{4}(?:\s*[-,]\s*\d{4})?)?[^\n]{0,80}/gi) ?? [];
    for (const match of matches) {
      const clean = match.replace(/\s+/g, " ").trim().slice(0, 140);
      if (clean && !notices.includes(clean)) notices.push(clean);
      if (notices.length >= 5) break;
    }
  }

  const rule = input.text ? classifyLicenseText(input.text) : null;
  if (rule) {
    return {
      state: rule.state,
      spdx: rule.spdx,
      name: rule.name,
      file: input.filePath,
      copyrightNotices: notices,
      attributionRequired: rule.attributionRequired || ATTRIBUTION_STATES.has(rule.state),
      obligations: rule.obligations,
      reuse: rule.reuse,
    };
  }

  /* Fall back to GitHub's SPDX detection when the text is not a known variant. */
  const spdx = input.githubSpdx?.trim() || null;
  const knownBySpdx = spdx
    ? RULES.find((entry) => entry.spdx.toLowerCase() === spdx.toLowerCase())
    : null;
  if (knownBySpdx) {
    return {
      state: knownBySpdx.state,
      spdx: knownBySpdx.spdx,
      name: knownBySpdx.name,
      file: input.filePath,
      copyrightNotices: notices,
      attributionRequired:
        knownBySpdx.attributionRequired || ATTRIBUTION_STATES.has(knownBySpdx.state),
      obligations: knownBySpdx.obligations,
      reuse: knownBySpdx.reuse,
    };
  }

  if (!input.filePath && !spdx) {
    return {
      state: "none-detected",
      spdx: null,
      name: "No license detected",
      file: null,
      copyrightNotices: notices,
      attributionRequired: false,
      obligations: [
        "No license file was found in the analyzed snapshot.",
        "Without a license, the default is all rights reserved. Do not treat this code as freely reusable.",
      ],
      reuse:
        "No license detected. Ask the repository owner for permission before reusing this code.",
    };
  }

  return {
    state: "review-required",
    spdx: spdx && spdx !== "NOASSERTION" ? spdx : null,
    name: input.githubName || spdx || "Custom license",
    file: input.filePath,
    copyrightNotices: notices,
    attributionRequired: true,
    obligations: [
      "The license text does not match a common standard license.",
      "Read the license file and confirm the reuse conditions before integration.",
    ],
    reuse: "License compatibility requires review before integration.",
  };
}
