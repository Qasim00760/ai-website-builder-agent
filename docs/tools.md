# Tools and models for each agent

Each agent gets the model that matches the difficulty of its job. Every agent has a list of Gemini models, strongest first; if one is busy or out of free requests, the next one is used, and Groq's `openai/gpt-oss-120b` is the last fallback. The lists can be changed in `.env`.

| Agent | Job | Models | Why |
| --- | --- | --- | --- |
| Orchestrator | Plans the sections, writes a brief for each agent, reviews the code, turns change requests into instructions | `gemini-3.8-flash` with thinking, then `gemini-3.6-flash`, `gemini-3.5-flash-lite` | Every decision passes through it, so it gets the strongest reasoning model on the free tier and is allowed to think before answering. |
| Design agent | Chooses colors, fonts and layout, writes the React and Tailwind code, applies fixes | `gemini-3.8-flash` with thinking, then `gemini-3.6-flash` | The page quality depends on this code. It needs a strong model with a long output limit that writes code which compiles. |
| Backend agent | Decides the contact form fields and success message | `gemini-3.6-flash`, then `gemini-3.5-flash-lite` | The decision is small for now (a handful of fields), so a moderate model is enough. The code itself comes from tested templates. |
| Asset agent | Picks search words for photos, Lucide icon names and a logo icon | `gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite` | The job is searching and picking, not writing code, so the lightest, fastest model is enough. |
| Execution agent | Shows each command, explains it and runs it after Allow | No language model | It must ask first every single time and explain commands the same way every time. A fixed list of known commands with written explanations is more reliable than a model, and a model can never invent a command to run. |

## Tools

**Planning: Gemini API.** The orchestrator is told to choose sections from what the business needs (a menu for a restaurant, a first visit section for a clinic) instead of a fixed list, and it writes three separate briefs: the asset agent gets only the business type, tone, photo and icon needs; the design agent gets the plan, colors and assets; the backend agent gets only what the form is for.

**Design and code: React, Tailwind CSS, Vite.** The design agent writes real components into `src/sections/`, `src/components/` and `src/App.jsx`. It works inside a fixed contract: theme color names instead of raw colors, `site.config.js` for business details and photos, and only React and lucide-react imports. Colors the agent chooses are checked for contrast and adjusted until text is readable. Two hero layouts are suggested per site from a seed, so similar businesses do not get the same page.

**Icons: Lucide.** Icons are code, so they go straight into React. Every icon name a model writes is checked against the real Lucide export list, and an unknown name is replaced with the closest real icon.

**Photos: Pexels, with Unsplash as a backup.** The asset agent writes concrete search words for each photo slot, and the same photo is never used twice on one page. Without a key, a soft gradient in the brand colors is used so the page still builds. Pexels allows 200 requests an hour on the free plan, which is far more than one page needs.

**Logo.** An uploaded logo is used in the header and footer. Without one, the asset agent makes a logo mark from a Lucide icon and the business name, plus a matching favicon.

**Contact form: Vercel serverless function.** `api/contact.js` hands the request to `server/contact/handler.js`, which checks the method, drops bots through a hidden field, limits repeated sends, validates against `schema.js` and passes the message to `deliver.js`. Delivery sends it to this app's inbox with a per-site key. New steps, such as saving to a database or sending an email, are added to the `deliveries` list in `deliver.js`.

**Commands: Vercel Sandbox online, child processes locally, behind a permission check.** A Vercel function cannot run terminal commands, so online each site gets its own Vercel Sandbox, a private Linux microVM that keeps its files, packages and git history between commands. On your own computer the commands run in `workspace/<site>`. Either way, `server/agents/execution.js` is the only file that runs a command. Other agents call `request()`, which saves the exact command, its explanation, its risk level and which agent asked. `allowAndRun()` runs a request only if it is still waiting, so a request can never run twice or without an answer. Commands run from a list of argument arrays rather than text a model wrote, secrets are added only at run time and hidden in what you see, and the app's own keys are removed from the command's environment.

**Saving progress: git.** Approving the design or the contact form saves the files as a version in the database and asks to commit them with git. Going back to a version runs `git checkout <commit> -- .`, which is marked as risky because it overwrites files.

**Preview: esbuild and the Tailwind CSS compiler.** The preview is built inside the app from the generated files, using the app's own copies of React and Lucide, so it is ready in about a second without installing anything. It runs in a sandboxed frame that cannot reach the app's storage. The production build from `npm run build` can be previewed too.

**Publishing: Vercel CLI.** `vercel deploy --prod` uploads the project, Vercel builds it and returns the live link. The command carries the inbox address and the site key as environment variables for the contact form.

## Free tier limits to plan around

- Gemini free tier limits requests per minute and per day for each model. One site uses about 7 to 10 model calls, so testing several sites in one sitting can reach the limit; the model lists move to the next model when that happens.
- Pexels: 200 requests per hour and 20,000 per month.
- Vercel Sandbox on the free Hobby plan: 5 hours of active CPU and 420 GB-hours of memory a month, and it is never charged; when the allowance runs out, new sandboxes wait for the next month. One install, build and deploy uses about two minutes of CPU.
