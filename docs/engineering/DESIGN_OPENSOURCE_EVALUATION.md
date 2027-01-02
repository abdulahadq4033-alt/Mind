# Open-Source Design-to-Code Evaluation

This document records Mind's evaluation of the four reference repositories for the Universal Design-to-Code Intelligence System. Mind uses **one unified orchestration pipeline** (`mind.design`) with interchangeable adapters rather than four separate competing engines.

| Repository | Purpose | Licence | Modules / Concepts Reused | Integration Decision |
|---|---|---|---|---|
| [abi/screenshot-to-code](https://github.com/abi/screenshot-to-code) | Image & mockup understanding | MIT | Image-to-structured-UI prompt framing, provider abstraction, output validation concepts | Adapted into `ImageDesignAdapter` using Mind's existing `InferencePipeline` + PNG/JPEG header parser; no separate UI or app wrapper. |
| [mikulgohil/Morph](https://github.com/mikulgohil/Morph) | Website inspection & token extraction | MIT | Computed CSS token extraction, multi-viewport (`1440x900`, `768x1024`, `390x844`) layout & asset inspection | Adapted into `WebsiteDesignAdapter` with SSRF protection (`assert_safe_public_url`), redirect validation, and static/Playwright extraction. |
| [blackridder22/PicassoWeb](https://github.com/blackridder22/PicassoWeb) | Visual validation & MCP tools | MIT | Token/component/route deviation comparison and MCP-backed visual verification loop | Adapted into `VisualValidationService` (`design_validation_results` table) and `report_design_implementation` MCP tool. |
| [Kedhareswer/design-skill-clone](https://github.com/Kedhareswer/design-skill-clone) | Multi-stage agent workflow & component specs | MIT | Staged component-level specification and coding-agent implementation contract | Adapted into `DesignProposalService`, `DesignSynthesisService`, and `mind://projects/{project_id}/design-contract` MCP resource. |

## Security & Licensing Controls
- No imported repository scripts or `postinstall` hooks are executed during analysis.
- Website imports enforce protocol allow-listing (`http`/`https`), block localhost/private/cloud-metadata IPs, reject embedded credentials, and cap redirects and payload size.
- Original repository URLs, commit SHAs, and SPDX licences are persisted in `DesignSourceProvenance` and `RepositoryImport`.
