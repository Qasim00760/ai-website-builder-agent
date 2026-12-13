// Orchestrator agent: plans the page, decides what each agent is told, reviews the work
// and turns problems or change requests into specific instructions for the right agent.
import { ask } from '../lib/llm.js';
import { checkSite } from '../lib/codecheck.js';
import { WRITING_RULES, SECTION_KINDS, ownerFacts, kebab, clip } from './shared.js';

const PLAN_SYSTEM = `You are the lead planner of a small web studio. You plan one landing page for one business.
Think about what this kind of business needs its page to do and who visits it. Choose the sections from that, not from a fixed list:
a clinic needs trust and an easy way to book, a restaurant needs its menu and hours, a gym needs energy and a clear first step.
Use between 5 and 8 sections. The first is always the hero and the last before the footer is always contact. Header and footer are added separately, do not list them.
Section kinds you can use: ${SECTION_KINDS.join(', ')}.

You also write a separate brief for each specialist, and each brief holds only what that specialist needs:
- asset: business type, tone, which photos are needed and what they should show, which items need icons, and an idea for a simple logo mark.
- design: the visual direction in words, what must be on the page, and what to avoid.
- backend: what the contact form is for and which details the business needs from a visitor.

${WRITING_RULES}

Reply with JSON:
{
  "businessType": "short label, e.g. family dental clinic",
  "category": "health | fitness | food | beauty | professional | trades | retail | education | tech | hospitality | creative | nonprofit | other",
  "audience": "who visits the page",
  "goal": "the one action a visitor should take",
  "tagline": "a short line under the name, max 8 words",
  "primaryCta": "button label for the main action, 2 to 4 words",
  "sections": [
    { "id": "kebab-case id", "kind": "one of the kinds", "title": "section heading idea", "navLabel": "1 or 2 words", "inNav": true,
      "purpose": "why this section exists for this business", "content": "what it should say, using the owner's facts", "items": 0 }
  ],
  "briefs": {
    "asset": { "businessType": "", "tone": ["", ""], "photos": [{ "slot": "hero", "subject": "what the photo shows, concrete" }], "iconGroups": [{ "section": "section id", "items": ["item names that need an icon"] }], "logoIdea": "one object or symbol that fits" },
    "design": { "direction": "two sentences on the look and feel", "mustInclude": [""], "avoid": [""] },
    "backend": { "purpose": "what the form is for", "details": ["details the business needs from a visitor"] }
  },
  "ownerChecklist": ["things the owner must confirm or replace before publishing, e.g. sample reviews, missing phone number"]
}`;

/** Makes a plan safe to build on, whatever the model returned. */
export function normalizePlan(raw, intake) {
  const plan = { ...raw };
  let sections = Array.isArray(raw.sections) ? raw.sections : [];
  const seen = new Set();
  sections = sections
    .map((s) => ({
      id: kebab(s.id || s.title || s.kind) || 'section',
      kind: SECTION_KINDS.includes(s.kind) ? s.kind : 'features',
      title: clip(s.title || s.kind, 80),
      navLabel: clip(s.navLabel || s.title || s.kind, 20),
      inNav: s.inNav !== false,
      purpose: clip(s.purpose, 300),
      content: clip(s.content, 800),
      items: Math.max(0, Math.min(8, Number(s.items) || 0)),
    }))
    .filter((s) => {
      if (['header', 'footer', 'nav', 'navbar'].includes(s.id) || seen.has(s.id)) return false;
      seen.add(s.id);
      return true;
    });
  if (!sections.find((s) => s.kind === 'hero')) sections.unshift({ id: 'hero', kind: 'hero', title: intake.name, navLabel: 'Home', inNav: false, purpose: 'First impression and main action', content: intake.description, items: 0 });
  const hero = sections.find((s) => s.kind === 'hero');
  hero.inNav = false;
  sections = [hero, ...sections.filter((s) => s !== hero)];
  let contact = sections.find((s) => s.kind === 'contact');
  if (!contact) contact = { id: 'contact', kind: 'contact', title: 'Get in touch', navLabel: 'Contact', inNav: true, purpose: 'Let visitors send a message', content: 'Contact form and details', items: 0 };
  sections = [...sections.filter((s) => s !== contact), contact].slice(-9);
  if (sections.length > 8) sections = [sections[0], ...sections.slice(-7)];
  plan.sections = sections;
  plan.tagline = clip(raw.tagline, 80);
  plan.primaryCta = clip(raw.primaryCta || 'Get in touch', 30);
  plan.businessType = clip(raw.businessType || 'local business', 60);
  plan.category = clip(raw.category || 'other', 20);
  plan.briefs = raw.briefs || {};
  plan.briefs.asset = plan.briefs.asset || {};
  plan.briefs.design = plan.briefs.design || {};
  plan.briefs.backend = plan.briefs.backend || {};
  plan.ownerChecklist = (Array.isArray(raw.ownerChecklist) ? raw.ownerChecklist : []).map((s) => clip(s, 200)).slice(0, 8);
  return plan;
}

export async function planPage(intake) {
  const { data, model } = await ask({
    role: 'orchestrator',
    task: 'plan',
    system: PLAN_SYSTEM,
    user: `${ownerFacts(intake)}\n\nPlan the landing page and write the three briefs.`,
    temperature: 0.7,
  });
  return { plan: normalizePlan(data, intake), model };
}

const REVIEW_SYSTEM = `You are the lead of a web studio reviewing a landing page your team built. Compare the code with the plan and the brand.
Look for: sections that do not do their job, copy that is vague, repetitive or sounds machine written, invented facts, a weak hero or call to action,
a layout that will break on a phone, poor visual hierarchy, text on images with low contrast, a contact form that does not fit the business,
and colors or fonts that do not match the brand. Ignore small taste differences. Only raise problems worth a fix.
Each problem goes to the agent who owns it: "design" for layout, copy and styling (files in src/sections, src/components except ContactForm, src/App.jsx, src/index.css),
"backend" for the contact form fields and the form logic (src/components/ContactForm.jsx, api, server), "asset" for photos, icons and the logo.
Instructions must be specific enough to act on without seeing your notes: name the file, the element and the change.
${WRITING_RULES}
Reply with JSON: { "verdict": "pass" | "fix", "score": 1-10, "summary": "two sentences for the owner", "issues": [{ "agent": "design|backend|asset", "file": "path", "problem": "", "instruction": "" }] }`;

function compactCode(files) {
  return Object.entries(files)
    .filter(([p, c]) => typeof c === 'string' && (/^src\/(sections|components)\//.test(p) || p === 'src/App.jsx' || p === 'src/index.css'))
    .map(([p, c]) => `=== ${p} ===\n${c.length > 9000 ? `${c.slice(0, 9000)}\n/* cut */` : c}`)
    .join('\n\n');
}

/**
 * Reviews the site: rule based checks first, then the model's judgement.
 * @returns {Promise<{verdict: string, issues: object[], passed: string[], summary: string, score: number|null, model: string|null}>}
 */
export async function reviewSite(site, { compileErrors = [], audits = [], useModel = true } = {}) {
  const check = checkSite({ files: site.files, plan: site.plan, compileErrors, audits });
  // Code that does not compile cannot be judged on taste yet.
  if (!useModel || compileErrors.length) {
    return { verdict: check.issues.length ? 'fix' : 'pass', issues: check.issues, passed: check.passed, summary: '', score: null, model: null };
  }
  const { data, model } = await ask({
    role: 'orchestrator',
    task: 'review',
    system: REVIEW_SYSTEM,
    user: `PLAN\n${JSON.stringify({ businessType: site.plan.businessType, goal: site.plan.goal, sections: site.plan.sections, design: site.plan.briefs.design }, null, 1)}
BRAND\n${JSON.stringify({ palette: site.design.palette, fonts: site.design.fonts, ownerColors: site.intake.brandColors || [] })}
OWNER FACTS\n${ownerFacts(site.intake)}
AUTOMATIC CHECKS ALREADY FOUND\n${check.issues.map((i) => `- ${i.file}: ${i.problem}`).join('\n') || 'nothing'}
CODE\n${compactCode(site.files)}`,
    temperature: 0.2,
  });
  const modelIssues = (Array.isArray(data.issues) ? data.issues : [])
    .filter((i) => ['design', 'backend', 'asset'].includes(i.agent) && i.instruction)
    .slice(0, 8)
    .map((i) => ({ agent: i.agent, file: clip(i.file, 80), problem: clip(i.problem, 300), instruction: clip(i.instruction, 600), source: 'review' }));
  const issues = [...check.issues, ...modelIssues];
  return {
    verdict: issues.length ? 'fix' : 'pass',
    issues,
    passed: check.passed,
    summary: clip(data.summary, 400),
    score: Number(data.score) || null,
    model,
  };
}

const ROUTE_SYSTEM = `You are the lead of a web studio. The owner asked for a change to their landing page in their own words.
Turn it into clear instructions for the agents who will do it:
- "design" changes layout, copy, sizes, spacing, colors and fonts (colors and fonts live in src/index.css), and sections.
- "backend" changes the contact form fields, labels, the success message and what happens to messages.
- "asset" changes photos, icons or the logo. For a new photo, say which slot (for example hero, about) and exactly what it should show.
Only include agents that have work to do. If the request is unclear, make the most sensible reading and say what you assumed.
Reply with JSON: { "summary": "one sentence describing what will change", "tasks": [{ "agent": "design|backend|asset", "instruction": "", "files": ["paths if known"], "slot": "photo slot, asset only", "photoSubject": "asset only" }] }`;

export async function routeChange(site, text) {
  const fileList = Object.keys(site.files).filter((p) => p.startsWith('src/') || p.startsWith('api/') || p.startsWith('server/'));
  const { data, model } = await ask({
    role: 'orchestrator',
    task: 'route',
    system: ROUTE_SYSTEM,
    user: `Owner's request: "${clip(text, 1000)}"
Sections: ${site.plan.sections.map((s) => `${s.id} (${s.title})`).join(', ')}
Photo slots: ${Object.keys(site.assets?.images || {}).join(', ') || 'none'}
Files: ${fileList.join(', ')}
Current colors: ${JSON.stringify(site.design?.palette || {})}, fonts: ${JSON.stringify(site.design?.fonts || {})}`,
    temperature: 0.2,
  });
  const tasks = (Array.isArray(data.tasks) ? data.tasks : [])
    .filter((t) => ['design', 'backend', 'asset'].includes(t.agent) && t.instruction)
    .slice(0, 5)
    .map((t) => ({ agent: t.agent, instruction: clip(t.instruction, 800), files: Array.isArray(t.files) ? t.files.slice(0, 6) : [], slot: t.slot || null, photoSubject: t.photoSubject || null }));
  if (!tasks.length) tasks.push({ agent: 'design', instruction: clip(text, 800), files: [] });
  return { summary: clip(data.summary || text, 300), tasks, model };
}
