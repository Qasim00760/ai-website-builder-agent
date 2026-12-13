// A scripted stand-in for the language models, so the whole pipeline can be tested
// without network access or API keys. It answers each agent's task with realistic output.

const BUSINESSES = {
  'Harbor Family Dental': {
    category: 'health', type: 'family dental clinic', icon: 'Smile', colors: { brand: '#0f6e6a', accent: '#e8a33d' }, fonts: { display: 'Fraunces', body: 'Inter' },
    sections: [['hero', 'hero', 'Gentle dental care for the whole family'], ['services', 'services', 'Treatments'], ['process', 'process', 'Your first visit'], ['team', 'team', 'Meet the dentists'], ['testimonials', 'testimonials', 'What patients say'], ['faq', 'faq', 'Questions'], ['contact', 'contact', 'Book a visit']],
  },
  'Ironside Strength Gym': {
    category: 'fitness', type: 'strength training gym', icon: 'Dumbbell', colors: { brand: '#111111', accent: '#e4ff3a' }, fonts: { display: 'Oswald', body: 'Work Sans' },
    sections: [['hero', 'hero', 'Get strong, the honest way'], ['programs', 'services', 'Programs'], ['coaches', 'team', 'Coaches'], ['pricing', 'pricing', 'Memberships'], ['contact', 'contact', 'Start with a free session']],
  },
  'Saffron Table': {
    category: 'food', type: 'Pakistani family restaurant', icon: 'UtensilsCrossed', colors: { brand: '#9a3412', accent: '#ca8a04' }, fonts: { display: 'Playfair Display', body: 'DM Sans' },
    sections: [['hero', 'hero', 'Home-style karahi in the heart of town'], ['menu', 'menu', 'From our kitchen'], ['about', 'about', 'Our story'], ['gallery', 'gallery', 'Inside Saffron Table'], ['hours', 'hours', 'Opening hours'], ['contact', 'contact', 'Reserve a table']],
  },
};

const pick = (text) => Object.keys(BUSINESSES).find((n) => text.includes(n)) || 'Harbor Family Dental';
const pascal = (s) => s.replace(/(^|-)(\w)/g, (_, __, c) => c.toUpperCase());

function plan(name) {
  const b = BUSINESSES[name];
  return {
    businessType: b.type,
    category: b.category,
    audience: 'local families and professionals nearby',
    goal: 'send a message to book',
    tagline: 'Care you can count on',
    primaryCta: 'Book a visit',
    sections: b.sections.map(([id, kind, title]) => ({ id, kind, title, navLabel: title.split(' ')[0], inNav: id !== 'hero', purpose: `Explain ${title.toLowerCase()}`, content: `Specific copy about ${title.toLowerCase()} for ${name}`, items: kind === 'services' || kind === 'menu' ? 4 : 0 })),
    briefs: {
      asset: { businessType: b.type, tone: ['Warm', 'Calm'], photos: [{ slot: 'hero', subject: `${b.type} interior` }, { slot: 'about', subject: `${b.type} team at work` }], iconGroups: [{ section: b.sections[1][0], items: ['First', 'Second', 'Third', 'Fourth'] }], logoIdea: b.icon },
      design: { direction: 'Warm and clear', mustInclude: ['clear call to action'], avoid: ['stock clichés'] },
      backend: { purpose: 'booking requests', details: ['preferred day', 'service'] },
    },
    ownerChecklist: ['Replace the sample reviews with real ones'],
  };
}

function sectionCode(id, kind, title, n) {
  const icons = ['ShieldCheck', 'Clock', 'HeartPulse', 'CalendarCheck'];
  if (kind === 'hero') {
    return `import { ArrowRight } from 'lucide-react';
import site from '../site.config.js';

export default function ${pascal(id)}() {
  return (
    <section id="${id}" className="scroll-mt-20 bg-surface">
      <div className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-16 sm:px-8 md:grid-cols-2 lg:py-24">
        <div>
          <h1 className="font-display text-4xl font-semibold leading-tight text-ink sm:text-5xl">${title}</h1>
          <p className="mt-5 max-w-prose text-lg text-muted">{site.tagline}</p>
          <a href="#contact" className="mt-8 inline-flex items-center gap-2 rounded-card bg-brand px-5 py-3 font-semibold text-brand-ink">
            Book a visit <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
        <img src={site.images.hero.url} alt={site.images.hero.alt} loading="eager" className="aspect-[4/3] w-full rounded-card object-cover" />
      </div>
    </section>
  );
}
`;
  }
  if (kind === 'contact') {
    return `import ContactForm from '../components/ContactForm.jsx';
import site from '../site.config.js';

export default function ${pascal(id)}() {
  return (
    <section id="${id}" className="scroll-mt-20 bg-surface-alt">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 sm:px-8 lg:grid-cols-5 lg:py-24">
        <div className="lg:col-span-2">
          <h2 className="font-display text-3xl font-semibold sm:text-4xl">${title}</h2>
          {site.contact.phone && <p className="mt-4 text-muted">Call {site.contact.phone}</p>}
        </div>
        <ContactForm className="lg:col-span-3" />
      </div>
    </section>
  );
}
`;
  }
  return `import { ${icons.join(', ')} } from 'lucide-react';

const items = [
${icons.map((icon, i) => `  { icon: ${icon}, title: 'Point ${i + 1}', text: 'A plain sentence about this part of the work.' },`).join('\n')}
];

export default function ${pascal(id)}() {
  return (
    <section id="${id}" className="scroll-mt-20 bg-${n % 2 ? 'surface' : 'surface-alt'}">
      <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 lg:py-24">
        <h2 className="font-display text-3xl font-semibold sm:text-4xl">${title}</h2>
        <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {items.map((item) => (
            <div key={item.title} className="rounded-card border border-line bg-surface p-6">
              <item.icon className="h-6 w-6 text-brand" aria-hidden="true" />
              <h3 className="mt-4 font-semibold">{item.title}</h3>
              <p className="mt-2 text-sm text-muted">{item.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
`;
}

function code(user, { brokenIcon }) {
  const lines = [...user.matchAll(/(src\/sections\/(\w+)\.jsx): <section id="([^"]+)"> (\w+)/g)];
  const files = [];
  lines.forEach(([, file, comp, id, kind], i) => files.push([file, sectionCode(id, kind, `${pascal(id)} section`, i)]));
  if (brokenIcon) files[1][1] = files[1][1].replace('ShieldCheck, ', 'ShieldCheck, ToothSparkle, ').replace('icon: ShieldCheck', 'icon: ToothSparkle');
  files.push(['src/components/Header.jsx', `import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import Logo from './Logo.jsx';
import site from '../site.config.js';

export default function Header() {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-surface/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3 sm:px-8">
        <Logo />
        <nav className="hidden gap-6 md:flex">{site.nav.map((l) => <a key={l.href} href={l.href} className="text-sm text-muted hover:text-ink">{l.label}</a>)}</nav>
        <button type="button" className="md:hidden" aria-label="Open menu" onClick={() => setOpen(!open)}>{open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}</button>
      </div>
      {open && <nav className="grid gap-2 px-5 pb-4 md:hidden">{site.nav.map((l) => <a key={l.href} href={l.href} onClick={() => setOpen(false)}>{l.label}</a>)}</nav>}
    </header>
  );
}
`]);
  files.push(['src/components/Footer.jsx', `import Logo from './Logo.jsx';
import site from '../site.config.js';

export default function Footer() {
  return (
    <footer className="bg-dark text-dark-ink">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-12 sm:px-8 md:flex-row md:justify-between">
        <Logo inverted />
        <p className="text-sm opacity-80">{site.contact.email}</p>
        <p className="text-sm opacity-60">{new Date().getFullYear()} {site.name}</p>
      </div>
    </footer>
  );
}
`]);
  const imports = lines.map(([, file, comp]) => `import ${comp} from './sections/${comp}.jsx';`).join('\n');
  files.push(['src/App.jsx', `import Header from './components/Header.jsx';
import Footer from './components/Footer.jsx';
${imports}

export default function App() {
  return (
    <>
      <Header />
      <main>
${lines.map(([, , comp]) => `        <${comp} />`).join('\n')}
      </main>
      <Footer />
    </>
  );
}
`]);
  return files.map(([f, c]) => `=== FILE: ${f} ===\n${c}`).join('\n');
}

/**
 * Creates a scripted model. Options let a test force a review problem and a broken icon.
 * calls records every call, so tests can check which agent did what.
 */
export function scriptedModel({ brokenIcon = true, reviewProblem = true } = {}) {
  const calls = [];
  let reviews = 0;
  const fn = async ({ role, task, system, user }) => {
    calls.push({ role, task });
    const name = pick(user);
    const b = BUSINESSES[name];
    switch (task) {
      case 'plan':
        return plan(name);
      case 'assets':
        return {
          photos: [{ slot: 'hero', query: `${b.type} interior`, orientation: 'landscape', alt: `Inside ${name}` }, { slot: 'about', query: 'team at work', orientation: 'landscape', alt: 'The team at work' }],
          icons: { [b.sections[1][0]]: { First: 'ShieldCheck', Second: 'NotARealIcon', Third: 'Clock', Fourth: 'HeartPulse' } },
          logo: { icon: b.icon, shape: 'rounded', nameCase: 'normal' },
        };
      case 'look':
        return { direction: 'Warm and clear', rationale: 'Fits the tone.', palette: { ...b.colors, surface: '#fffdf8', surfaceAlt: '#f5f1e8', ink: '#1c1917', muted: '#78716c', dark: '#1c1917' }, fonts: b.fonts, radius: 'soft', heroLayout: 'split', sectionStyle: 'Generous spacing.' };
      case 'code':
        return code(user, { brokenIcon });
      case 'form':
      case 'form-fix': {
        const fields = [
          { name: 'name', label: 'Your name', type: 'text', required: true },
          { name: 'email', label: 'Email', type: 'email', required: true },
          { name: 'phone', label: 'Phone', type: 'tel', required: false },
          { name: 'service', label: 'Service', type: 'select', required: true, options: ['Check-up', 'Cleaning', 'Whitening'] },
          { name: 'message', label: 'Anything we should know', type: 'textarea', required: false },
        ];
        if (task === 'form-fix') fields.splice(3, 0, { name: 'preferredDay', label: 'Preferred day', type: 'date', required: false });
        return { heading: 'Book a visit', intro: 'Tell us what you need.', fields, submitLabel: 'Request a visit', successTitle: 'Request received', successMessage: 'We will call you to confirm a time.', privacyNote: 'We only use your details to reply.' };
      }
      case 'review':
        reviews += 1;
        if (reviewProblem && reviews === 1) {
          return { verdict: 'fix', score: 6, summary: 'Good start.', issues: [{ agent: 'design', file: 'src/sections/Hero.jsx', problem: 'The hero call to action is weak', instruction: 'Change the hero button text to "Book your first visit".' }] };
        }
        return { verdict: 'pass', score: 8, summary: 'Clear page that fits the business.', issues: [] };
      case 'fix': {
        // Apply the instructions crudely: fix icon names and the hero button.
        const out = [];
        for (const m of user.matchAll(/=== FILE: (\S+) ===\n([\s\S]*?)(?=\n=== FILE: |\n\nIf a fix needs)/g)) {
          let body = m[2].replace(/ToothSparkle/g, 'Sparkle'.replace('Sparkle', 'Smile')).replace('Book a visit <ArrowRight', 'Book your first visit <ArrowRight');
          if (/warmer|colou?r/i.test(user) && m[1] === 'src/index.css') body = body.replace(/--color-brand: #[0-9a-f]{6}/i, '--color-brand: #b45309');
          out.push(`=== FILE: ${m[1]} ===\n${body}`);
        }
        return out.join('\n');
      }
      case 'route': {
        const ask = (user.match(/Owner's request: "([^"]*)"/) || [])[1] || '';
        if (/photo/i.test(ask)) return { summary: 'New hero photo', tasks: [{ agent: 'asset', instruction: 'New hero photo', slot: 'hero', photoSubject: 'smiling patient' }] };
        if (/field|date/i.test(ask)) return { summary: 'Add a preferred day field', tasks: [{ agent: 'backend', instruction: 'Add a preferred day field' }] };
        return { summary: 'Use warmer colors', tasks: [{ agent: 'design', instruction: 'Use a warmer brand colour in src/index.css', files: ['src/index.css'] }] };
      }
      default:
        throw new Error(`No scripted answer for ${role}/${task}`);
    }
  };
  fn.calls = calls;
  return fn;
}

export const SAMPLE_INTAKES = [
  { name: 'Harbor Family Dental', description: 'A family dental clinic offering check-ups, cleaning, whitening and gentle care for children.', tone: ['Calm', 'Trustworthy'], location: 'Islamabad', extra: '', brandColors: [], contact: { email: 'hello@harbordental.pk', phone: '+92 51 000 0000', address: '', hours: 'Mon to Sat, 9am to 6pm' } },
  { name: 'Ironside Strength Gym', description: 'A strength gym with coached barbell classes, open gym hours and beginner programs.', tone: ['Bold', 'Energetic'], location: 'Lahore', extra: 'First session is free.', brandColors: ['#111111', '#e4ff3a'], contact: { email: '', phone: '+92 42 000 0000', address: '', hours: '' } },
  { name: 'Saffron Table', description: 'A Pakistani family restaurant serving karahi, BBQ and fresh naan, with dine-in and takeaway.', tone: ['Warm', 'Friendly'], location: 'Peshawar', extra: '', brandColors: [], contact: { email: 'table@saffron.pk', phone: '', address: 'University Road, Peshawar', hours: 'Daily 12pm to 11pm' } },
];
