# AI Website Builder Agent

Five AI agents that plan, design and code a landing page for any business from a short description, then put it online. The agents may run terminal commands, such as installing packages, building, saving versions with git and deploying, but nothing runs until you press Allow.

## Live Demo

[ai-website-builder-agent-psi.vercel.app](https://ai-website-builder-agent-psi.vercel.app/)

Anyone can build up to five sites a day on the demo. Publishing is for the owner only.

### Sample sites

Three landing pages built and published with the agent, each in its own Vercel project:

| Business | Live site |
| --- | --- |
| Saffron Table, restaurant | [saffron-table-4dfd.vercel.app](https://saffron-table-4dfd.vercel.app) |
| Ironside Strength Gym, gym in Gulberg, Lahore | [ironside-strength-gym-fdc0.vercel.app](https://ironside-strength-gym-fdc0.vercel.app) |
| Harbor Family Dental, clinic in F-7, Islamabad | [harbor-family-dental-3efb.vercel.app](https://harbor-family-dental-3efb.vercel.app) |

The contact form on each site sends messages to the builder's Inbox.

## Tech Stack

- **Frontend:** React 19, Vite, Tailwind CSS
- **Backend:** Node.js, Express 5, deployed as one Vercel serverless function
- **Command runner:** Vercel Sandbox (a private Linux microVM per site) online, or your own computer when you run the app locally
- **Language models:** Google Gemini for every agent, Groq (`openai/gpt-oss-120b`) as an optional fallback
- **Preview:** esbuild and the Tailwind CSS compiler, inside the app, with no install step
- **Generated sites:** React, Vite, Tailwind CSS, Lucide icons, a Vercel serverless function for the contact form
- **Photos:** Pexels API, Unsplash API (optional)
- **Storage:** Supabase Postgres, or JSON files when running on your own computer
- **Publishing:** Vercel CLI, run by the execution agent after you allow it
- **Version history:** git, in each site's project folder

## Getting Started

Requirements: Node.js 22 and git.

```bash
git clone https://github.com/Qasim00760/ai-website-builder-agent.git
cd ai-website-builder-agent
npm install
cp .env.example .env
```

Add `GEMINI_API_KEY` to `.env`, and `PEXELS_API_KEY` for photos. Without Supabase keys the app keeps everything in `data/`, and each site's project folder is created in `workspace/`.

```bash
npm run dev     # app on http://localhost:5173, API on port 8787
npm test        # full pipeline with a scripted model, no keys needed
FULL_BUILD=1 npm test   # also runs a real npm install and vite build of a generated site
```

For production: `npm run build`, then `npm start` serves the app and the API on one port.

### Database setup

Open your Supabase project, go to **SQL Editor**, paste `supabase/migrations/001_schema.sql` and press **Run**. The tables start with `wb_`, so they can share a project with other apps.

### Deploy on Vercel

Import the repository in Vercel and add the environment variables below; `vercel.json` sets up the function and routes. A Vercel function cannot run terminal commands itself, so when the app is online the execution agent runs them in a Vercel Sandbox, one per site, which keeps its files, packages and git history between commands. The sandbox signs in with the project's own OIDC token, so it needs no extra key. On your own computer the commands run in `workspace/` instead.

## Environment Variables

| Name | Needed for |
| --- | --- |
| `GEMINI_API_KEY` | All agents (required) |
| `GROQ_API_KEY` | Fallback when Gemini is busy or out of free requests |
| `PEXELS_API_KEY` | Stock photos (`UNSPLASH_ACCESS_KEY` is an optional second source) |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Keeping sites, versions, commands and messages in Postgres |
| `DEPLOY_TOKEN` | Publishing sites to Vercel (a Vercel access token; Vercel keeps names starting with `VERCEL_` for itself) |
| `ADMIN_PASSWORD` | Online: only the owner can publish and see every site |
| `PUBLIC_URL` | Where published sites send contact messages (on Vercel the production address is used by default) |

Model lists per agent, daily limits, folders and where commands run (`EXECUTION_RUNNER`) can be changed too; see `.env.example`.

## Screenshots

Start page with the five agents:

![Start page](docs/screenshots/home.png)

Describing a new business:

![New site form](docs/screenshots/new-site.png)

The builder: agents and their activity on the left, the live preview on the right:

![Builder with live preview](docs/screenshots/builder.png)

The execution agent asking before it runs a command:

![Permission request](docs/screenshots/permission.png)

## How it works

1. **Intake.** You give the business name, what it does, its tone, and optionally brand colors, a logo and contact details.
2. **Orchestrator agent** plans the sections this kind of business needs and writes a separate brief for each agent, so each one sees only what it needs.
3. **Asset agent** picks Lucide icons, searches Pexels for photos that match each section, and makes a logo mark from an icon and the business name when no logo was uploaded.
4. **Design agent** chooses colors, fonts and a hero layout that fit the business (calmer for a clinic, bolder for a gym), checks the colors for readable contrast, then writes the React and Tailwind code.
5. **Backend agent** decides which details the contact form should ask for and generates the form, the validation and the `api/contact` function, split into small modules so a database or email can be added later.
6. **Review.** The orchestrator runs automatic checks (the code compiles, every planned section is there, only real Lucide icons, no raw colors, alt text, responsive classes, no stock marketing words), loads the page at desktop and phone width in your browser to catch errors and overflow, and asks the model to judge the page against the plan. Each problem goes back to the agent who owns it, for up to two fix rounds.
7. **Live preview.** The page shows in a sandboxed frame at desktop, tablet or phone width. You can ask for changes in plain words; the orchestrator turns them into instructions for the right agent.
8. **Execution agent.** It is the only part of the app that runs commands, on your computer or in the site's Vercel Sandbox. Approving the design or the contact form asks to save a git commit. Building asks to run `npm install` and `npm run build`. Publishing asks to run `vercel deploy`. Each request shows the exact command, a plain explanation and a risk label, and commands that overwrite or delete files are marked as risky in red. A request runs once, only after Allow.
9. **Publishing.** Vercel builds and hosts the site and gives a live link. Messages sent through its contact form arrive in the app's Inbox.

The choice of tools and models for each agent is explained in [docs/tools.md](docs/tools.md).

## Project Structure

```
server/
  agents/
    orchestrator.js   plan, review and change routing
    asset.js          icons, photos and logo
    design.js         design system and React code
    backend.js        contact form and its serverless function
    execution.js      command requests, risk labels and running allowed commands
    shared.js         writing rules and helpers
  lib/
    preview.js        instant preview with esbuild and Tailwind
    codecheck.js      the orchestrator's automatic checks
    palette.js        contrast checks for the chosen colors
    runners/          where commands run: this computer or a Vercel Sandbox
    workspace.js      each site's project folder on this computer
    store.js          Supabase or local JSON storage
    llm.js            model lists per agent with fallbacks
  site-template/      fixed parts of every generated site
  pipeline.js         the build steps, approvals and what happens after each command
  app.js              API, inbox and preview routes
  tests/              pipeline test with a scripted model
api/index.js          Vercel function entry
src/                  the web app (React, Tailwind)
supabase/migrations/  database schema
vercel.json           function settings and routes
```

## Future work

This phase builds one landing page. The next phase extends the same agents to a full website: more pages and navigation between them, user accounts, a database and an admin panel for editing content without touching code. The backend agent's `server/contact` modules and the orchestrator's section planning were written with that in mind.
