# Skills for building HYLQ

Third-party agent skills installed at Rizky's request on 2026-12-30. Each folder is an
unmodified copy of the upstream skill at the pinned commit, except where noted. All
upstream licences are MIT or Apache-2.0; licence and copyright stay with the authors.

| Skill | Source (repo @ commit) | Licence | Used in HYLQ for |
|---|---|---|---|
| frontend-design | anthropics/skills @ 719bc4d | Apache-2.0 (LICENSE.txt in folder) | hylq.fi and Terminal UI |
| diagram-maker | openclaw/openclaw @ 0cafb70 | MIT | architecture and flow diagrams in docs |
| ponytail-audit | DietrichGebert/ponytail @ c018488 | MIT | repo quality and safety audit |
| create-prd | phuryn/pm-skills @ 9af7bfd | MIT | spec before a new module |
| grilling | mattpocock/skills @ 688f28b | MIT | stress-testing a plan before building |
| csv-data-visualizer | ailabs-393/ai-labs-claude-skills @ 1a12bc7 | MIT | quick charts from exported data |
| seo-audit | coreyhaines31/marketingskills @ 52e78c7 | MIT | hylq.fi search visibility |
| marketing-plan | coreyhaines31/marketingskills @ 52e78c7 | MIT | go-to-market plan |
| video | coreyhaines31/marketingskills @ 52e78c7 | MIT | X videos |
| huashu-motion | alchaincyf/huashu-motion @ eae3d7f | MIT | X animations and launch films |
| humanizer | blader/humanizer @ 772ddef | MIT | tweets, articles, partner messages |
| newsworthiness-check | elvisun/newsjack @ 48e6e82 | MIT | deciding what is worth announcing |
| deep-research | bytedance/deer-flow @ 399b0f1 | MIT | research before outreach or content |
| compliance-audit | jeremylongshore/tons-of-skills-marketplace @ 29537ea | MIT | site and airdrop page readiness review |
| contract-review | anthropics/knowledge-work-plugins @ cda82fc | Apache-2.0 | partner agreements |
| sop-writer | genspark-ai/genoffice @ 2fe04a9 | Apache-2.0 | runbooks (incidents, payouts) |
| meeting-minutes | genspark-ai/genoffice @ 2fe04a9 | Apache-2.0 | partner call notes |
| skill-inspector | NVIDIA/SkillSpector @ c41a67a | Apache-2.0 | reviewing future skills before install |
| linkedin-content | alirezarezvani/claude-skills @ 40b19f3 | MIT | not needed yet |
| cv-tailor | zebbern/claude-code-guide @ 5b2b2b1 | MIT | not needed yet |
| socratic-tutor | HKUDS/DeepTutor @ 37d9d98 | Apache-2.0 | not needed yet |

## Changes from upstream

- `humanizer`: only SKILL.md, README.md and LICENSE are kept (the repo's plugin manifests, tests and CI files are left out).
- `csv-data-visualizer`: the placeholder `index.js` and `package.json` are left out.
- `huashu-motion/bin/om`: the npm fallback is pinned to `huashu-motion@0.6.1` instead of the latest version.

## Review notes (2026-12-30)

Every SKILL.md and every script was read or scanned by hand for hidden instructions,
network calls, shell execution and secret access; none were found. NVIDIA's SkillSpector
scanner was not run. Not covered by that review:

- The `huashu-motion` npm package (23 MB) that `bin/om` downloads and runs. Read it before the first run.
- `pip install pandas plotly numpy` that `csv-data-visualizer` asks for.

Skills are instructions from outside the project. Rizky's instructions and the project
rules win wherever they differ.
