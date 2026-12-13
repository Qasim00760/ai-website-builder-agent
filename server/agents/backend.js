// Backend agent: builds the contact form and the serverless function behind it.
// The model decides which details this business needs from a visitor; the code is produced
// from tested templates, so the form always works. The server code is split into small
// modules (schema, validation, delivery, handler) so the next phase can add a database,
// accounts or email without rewriting it.
import { ask } from '../lib/llm.js';
import { WRITING_RULES, clip } from './shared.js';

const TYPES = ['text', 'email', 'tel', 'textarea', 'select', 'date', 'number'];

const SYSTEM = `You design the contact form for a small business landing page and decide what happens to a message.
Ask only for what the business needs to answer a visitor well; every extra field loses visitors. Use 3 to 6 fields, never more than 6, and only one name field.
Always include a way to reply (email, or phone when the business works by phone) and a message box.
Add a choice list when the visitor should pick something (a service, a class, a table size), using the business's real offer.
Labels are short and plain. Placeholders are short examples (under 60 characters) in the format used where the business is, for example a Pakistani phone number for a business in Pakistan. The success message tells the visitor what happens next and when, without promising a time the owner did not give.
${WRITING_RULES}
Reply with JSON:
{ "heading": "", "intro": "one sentence above the form",
  "fields": [{ "name": "camelCase", "label": "", "type": "${TYPES.join('|')}", "required": true, "placeholder": "", "options": ["for select only"], "maxLength": 0 }],
  "submitLabel": "", "successTitle": "", "successMessage": "", "privacyNote": "one short sentence on how the details are used" }`;

const FIELD_NAME = /^[a-z][a-zA-Z0-9]{0,29}$/;

// Shortens text at a word boundary, so a hint never stops mid-word.
function clipWords(text, n) {
  const t = String(text || '').trim();
  if (t.length <= n) return t;
  const cut = t.slice(0, n);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), 0)).replace(/[,;:\s]+$/, '');
}

export function normalizeSpec(raw) {
  const fields = [];
  const names = new Set(['website']); // "website" is kept free for the spam trap.
  for (const f of Array.isArray(raw.fields) ? raw.fields : []) {
    const name = String(f.name || '').replace(/[^a-zA-Z0-9]/g, '');
    const type = TYPES.includes(f.type) ? f.type : 'text';
    if (!FIELD_NAME.test(name) || names.has(name)) continue;
    names.add(name);
    const field = {
      name,
      label: clip(f.label || name, 40),
      type,
      required: Boolean(f.required),
      placeholder: clipWords(f.placeholder, 90),
      maxLength: type === 'textarea' ? 2000 : Math.min(Number(f.maxLength) || 120, 200),
    };
    if (type === 'select') {
      field.options = (Array.isArray(f.options) ? f.options : []).map((o) => clip(o, 50)).filter(Boolean).slice(0, 10);
      if (field.options.length < 2) field.type = 'text';
    }
    fields.push(field);
    if (fields.length === 6) break;
  }
  if (!fields.some((f) => /name/i.test(f.name) || /name/i.test(f.label))) fields.unshift({ name: 'name', label: 'Your name', type: 'text', required: true, placeholder: '', maxLength: 80 });
  if (!fields.some((f) => f.type === 'email' || f.type === 'tel')) fields.splice(1, 0, { name: 'email', label: 'Email', type: 'email', required: true, placeholder: '', maxLength: 120 });
  if (!fields.some((f) => f.type === 'textarea')) fields.push({ name: 'message', label: 'Message', type: 'textarea', required: true, placeholder: '', maxLength: 2000 });
  // A reply needs at least one way to reach the visitor.
  const reply = fields.find((f) => f.type === 'email') || fields.find((f) => f.type === 'tel');
  reply.required = true;
  return {
    heading: clip(raw.heading || 'Send us a message', 60),
    intro: clip(raw.intro, 200),
    fields,
    submitLabel: clip(raw.submitLabel || 'Send message', 30),
    successTitle: clip(raw.successTitle || 'Message sent', 60),
    successMessage: clip(raw.successMessage || 'Thank you. We will reply as soon as we can.', 240),
    privacyNote: clip(raw.privacyNote || 'Your details are only used to reply to you.', 160),
  };
}

export async function designForm({ brief, businessType, intake, instruction, previous }) {
  const { data, model } = await ask({
    role: 'backend',
    task: instruction ? 'form-fix' : 'form',
    system: SYSTEM,
    user: `Business type: ${businessType}
What the form is for: ${brief.purpose || 'general enquiries'}
Details the business needs: ${(brief.details || []).join(', ') || 'not specified'}
Owner's other details: ${clip(intake.extra, 600) || 'none'}
${previous ? `Current form: ${JSON.stringify(previous)}\nChange requested: ${instruction}\nReturn the full updated form.` : ''}`,
    temperature: 0.4,
  });
  return { spec: normalizeSpec(data), model };
}

const js = (v) => JSON.stringify(v);

/** All files the backend agent owns, generated from the form spec. */
export function formFiles(spec) {
  const fieldMarkup = spec.fields
    .map((f) => {
      const id = `cf-${f.name}`;
      const common = `id="${id}" name="${f.name}"${f.required ? ' required' : ''} maxLength={${f.maxLength}}`;
      const wide = f.type === 'textarea' || spec.fields.length % 2 === 1 ? ' sm:col-span-2' : '';
      let control;
      if (f.type === 'textarea') control = `<textarea ${common} rows={5} placeholder=${js(f.placeholder)} className={inputClass} />`;
      else if (f.type === 'select')
        control = `<select ${common.replace(/ maxLength=\{\d+\}/, '')} defaultValue="" className={inputClass}>
            <option value="" disabled>Choose one</option>
            ${f.options.map((o) => `<option value=${js(o)}>${o.replace(/[{}<>]/g, '')}</option>`).join('\n            ')}
          </select>`;
      else {
        const auto = { name: 'name', email: 'email', phone: 'tel' }[f.name] || (f.type === 'email' ? 'email' : f.type === 'tel' ? 'tel' : 'off');
        control = `<input type="${f.type}" ${common} autoComplete="${auto}" placeholder=${js(f.placeholder)} className={inputClass} />`;
      }
      return `        <label htmlFor="${id}" className="block${wide}">
          <span className="mb-1.5 block text-sm font-medium">
            ${f.label.replace(/[{}<>]/g, '')}${f.required ? '' : ' <span className="font-normal opacity-70">(optional)</span>'}
          </span>
          ${control}
        </label>`;
    })
    .join('\n');

  const contactForm = `// Contact form. Written by the backend agent from the form spec; posts to /api/contact.
import { useState } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';

const ENDPOINT = import.meta.env.VITE_CONTACT_ENDPOINT || '/api/contact';
const inputClass =
  'w-full rounded-card border border-line bg-surface px-3.5 py-2.5 text-ink placeholder:text-muted/70 outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/20';

export default function ContactForm({ className = '' }) {
  const [state, setState] = useState('idle');
  const [error, setError] = useState('');

  async function onSubmit(event) {
    event.preventDefault();
    setState('sending');
    setError('');
    const data = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'The message could not be sent. Please try again.');
      setState('sent');
    } catch (err) {
      setError(err.message);
      setState('idle');
    }
  }

  if (state === 'sent') {
    return (
      <div className={\`rounded-card border border-line bg-surface p-8 text-ink \${className}\`} role="status">
        <CheckCircle2 className="h-8 w-8 text-brand" aria-hidden="true" />
        <p className="mt-4 font-display text-xl font-semibold">${spec.successTitle.replace(/[{}<>]/g, '')}</p>
        <p className="mt-2 text-muted">${spec.successMessage.replace(/[{}<>]/g, '')}</p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className={\`rounded-card border border-line bg-surface p-6 text-ink shadow-sm sm:p-8 \${className}\`} noValidate={false}>
      <div className="grid gap-4 sm:grid-cols-2">
${fieldMarkup}
        <div className="hidden" aria-hidden="true">
          <label htmlFor="cf-website">Leave this field empty</label>
          <input id="cf-website" name="website" type="text" tabIndex={-1} autoComplete="off" />
        </div>
      </div>
      {error && (
        <p className="mt-4 rounded-card border border-line bg-surface-alt px-3 py-2 text-sm text-ink" role="alert">
          {error}
        </p>
      )}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted">${spec.privacyNote.replace(/[{}<>]/g, '')}</p>
        <button
          type="submit"
          disabled={state === 'sending'}
          className="inline-flex items-center justify-center gap-2 rounded-card bg-brand px-5 py-3 font-semibold text-brand-ink transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-60"
        >
          {state === 'sending' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          ${spec.submitLabel.replace(/[{}<>]/g, '')}
        </button>
      </div>
    </form>
  );
}
`;

  const schema = `// The fields the contact form accepts. Generated from the form the backend agent designed.
export const fields = ${JSON.stringify(
    spec.fields.map((f) => ({ name: f.name, label: f.label, type: f.type, required: f.required, maxLength: f.maxLength, ...(f.options ? { options: f.options } : {}) })),
    null,
    2,
  )};
`;

  const validate = `// Checks a submitted message against the field list. Returns { data } or { error }.
const EMAIL = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/;
const PHONE = /^[+()\\d\\s.-]{6,25}$/;

export function validate(input, fields) {
  if (!input || typeof input !== 'object') return { error: 'The form was empty.' };
  const data = {};
  for (const field of fields) {
    const raw = input[field.name];
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value) {
      if (field.required) return { error: \`Please fill in "\${field.label}".\` };
      continue;
    }
    if (value.length > field.maxLength) return { error: \`"\${field.label}" is too long.\` };
    if (field.type === 'email' && !EMAIL.test(value)) return { error: 'Please enter a valid email address.' };
    if (field.type === 'tel' && !PHONE.test(value)) return { error: 'Please enter a valid phone number.' };
    if (field.type === 'select' && !field.options.includes(value)) return { error: \`Please choose an option for "\${field.label}".\` };
    data[field.name] = value;
  }
  return { data };
}
`;

  const deliver = `// Where a message goes after it passes validation.
// Today: the website builder's inbox, where the owner reads it. Later phases can add
// more steps to this list (save to a database, send an email) without changing the handler.
const deliveries = [
  async function toBuilderInbox(message) {
    const url = process.env.CONTACT_INBOX_URL;
    if (!url) throw new Error('CONTACT_INBOX_URL is not set');
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Site-Key': process.env.CONTACT_SITE_KEY || '' },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(\`Inbox answered \${res.status}\`);
  },
];

export async function deliver(message) {
  for (const step of deliveries) await step(message);
}
`;

  const handler = `// Handles a contact form submission: method check, spam trap, validation, delivery.
import { fields } from './schema.js';
import { validate } from './validate.js';
import { deliver } from './deliver.js';

// A small limit per visitor while the function stays warm.
const recent = new Map();
function tooMany(ip) {
  const now = Date.now();
  const list = (recent.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  list.push(now);
  recent.set(ip, list);
  return list.length > 5;
}

export async function handleContact({ method, body, ip }) {
  if (method !== 'POST') return { status: 405, body: { error: 'Use POST.' } };
  let input = body;
  if (typeof input === 'string') {
    try {
      input = JSON.parse(input);
    } catch {
      return { status: 400, body: { error: 'The form data could not be read.' } };
    }
  }
  // Bots fill every field, people never see this one.
  if (input && input.website) return { status: 200, body: { ok: true } };
  if (tooMany(ip || 'unknown')) return { status: 429, body: { error: 'Too many messages. Please try again later.' } };
  const { data, error } = validate(input, fields);
  if (error) return { status: 400, body: { error } };
  try {
    await deliver({ fields: data, sentAt: new Date().toISOString() });
    return { status: 200, body: { ok: true } };
  } catch (err) {
    console.error('Contact delivery failed:', err.message);
    return { status: 502, body: { error: 'The message could not be delivered. Please try again or use the details on this page.' } };
  }
}
`;

  const api = `// Vercel serverless function for the contact form. The logic lives in server/contact.
import { handleContact } from '../server/contact/handler.js';

export default async function handler(req, res) {
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const result = await handleContact({ method: req.method, body: req.body, ip });
  res.status(result.status).json(result.body);
}
`;

  return {
    'src/components/ContactForm.jsx': contactForm,
    'server/contact/schema.js': schema,
    'server/contact/validate.js': validate,
    'server/contact/deliver.js': deliver,
    'server/contact/handler.js': handler,
    'api/contact.js': api,
  };
}
