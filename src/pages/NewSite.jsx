import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ImagePlus, X } from 'lucide-react';
import { api } from '../lib/api';
import { ErrorNote, Field, Spinner } from '../components/ui';

const EXAMPLES = [
  {
    name: 'Harbor Family Dental',
    description: 'A family dental clinic in Islamabad offering check-ups, cleaning, whitening and gentle care for children and nervous patients.',
    tone: ['Calm', 'Trustworthy'],
    location: 'F-7, Islamabad',
    extra: 'Services: check-ups, cleaning, whitening, fillings, children\'s dentistry. Evening appointments on weekdays.',
  },
  {
    name: 'Ironside Strength Gym',
    description: 'A strength gym with coached barbell classes, open gym hours and an eight-week beginner program. The first session is free.',
    tone: ['Bold', 'Energetic'],
    location: 'Gulberg, Lahore',
    extra: 'Programs: Beginner Strength (8 weeks), Barbell Club, Open Gym. Coaches: Sana and Bilal.',
  },
  {
    name: 'Saffron Table',
    description: 'A Pakistani family restaurant serving chicken and mutton karahi, BBQ, fresh naan and lassi, for dine-in, takeaway and family gatherings.',
    tone: ['Warm', 'Friendly'],
    location: 'University Road, Peshawar',
    extra: 'Open daily 12pm to 11pm. Family hall seats 60. Bookings for gatherings by phone or the form.',
  },
];

const empty = { name: '', description: '', tone: [], location: '', extra: '', colors: false, brandColors: ['#0f766e', '#f59e0b'], contact: { email: '', phone: '', address: '', hours: '' } };

export default function NewSite({ session }) {
  const [form, setForm] = useState(empty);
  const [logo, setLogo] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const tones = session?.tones || ['Calm', 'Friendly', 'Bold', 'Premium', 'Playful', 'Professional', 'Warm', 'Minimal', 'Energetic', 'Trustworthy'];

  useEffect(() => {
    document.title = 'New site | Website Builder Agent';
  }, []);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setContact = (patch) => setForm((f) => ({ ...f, contact: { ...f.contact, ...patch } }));

  function toggleTone(t) {
    set({ tone: form.tone.includes(t) ? form.tone.filter((x) => x !== t) : form.tone.length < 3 ? [...form.tone, t] : form.tone });
  }

  function pickLogo(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 1_000_000) return setError(new Error('The logo must be smaller than 1 MB.'));
    const reader = new FileReader();
    reader.onload = () => setLogo({ name: file.name, dataUrl: reader.result });
    reader.readAsDataURL(file);
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { id } = await api.post('/sites', {
        name: form.name,
        description: form.description,
        tone: form.tone,
        location: form.location,
        extra: form.extra,
        brandColors: form.colors ? form.brandColors : [],
        contact: form.contact,
        logo: logo ? { dataUrl: logo.dataUrl } : undefined,
      });
      navigate(`/sites/${id}`);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <div className="h-full overflow-y-auto">
      <form onSubmit={submit} className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[1fr_300px]">
        <div className="space-y-6">
          <div>
            <h1 className="text-2xl font-semibold">New landing page</h1>
            <p className="mt-1 text-sm text-muted">Tell the agents about the business. Only the name and the description are required.</p>
          </div>

          <div className="card space-y-5 p-6">
            <p className="label">The business</p>
            <Field label="Business name">
              <input className="input" value={form.name} onChange={(e) => set({ name: e.target.value })} maxLength={60} placeholder="For example, Harbor Family Dental" required />
            </Field>
            <Field label="What does it do?" hint="Who it serves, what it offers and anything that makes it different.">
              <textarea className="input min-h-28" value={form.description} onChange={(e) => set({ description: e.target.value })} maxLength={1200} required />
            </Field>
            <div>
              <span className="mb-1.5 flex items-baseline justify-between text-sm font-medium">
                Tone <span className="text-xs font-normal text-muted">Up to three</span>
              </span>
              <div className="flex flex-wrap gap-2">
                {tones.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => toggleTone(t)}
                    aria-pressed={form.tone.includes(t)}
                    className={`rounded-full border px-3 py-1 text-sm transition ${form.tone.includes(t) ? 'border-brand bg-brand-soft text-brand' : 'border-line bg-white text-ink-2 hover:border-zinc-300'}`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <Field label="Location or area served" optional>
              <input className="input" value={form.location} onChange={(e) => set({ location: e.target.value })} maxLength={120} />
            </Field>
            <Field label="Other details" optional hint="Services or menu items, offers, opening times, team names, real customer reviews. The agents only state facts you give here.">
              <textarea className="input min-h-24" value={form.extra} onChange={(e) => set({ extra: e.target.value })} maxLength={2000} />
            </Field>
          </div>

          <div className="card space-y-5 p-6">
            <p className="label">Brand</p>
            <label className="flex items-center gap-2.5 text-sm">
              <input type="checkbox" className="h-4 w-4 accent-brand" checked={form.colors} onChange={(e) => set({ colors: e.target.checked })} />
              The business already has brand colors
            </label>
            {form.colors ? (
              <div className="flex flex-wrap gap-4">
                {['Main color', 'Second color'].map((label, i) => (
                  <label key={label} className="flex items-center gap-2.5 text-sm">
                    <input
                      type="color"
                      value={form.brandColors[i]}
                      onChange={(e) => set({ brandColors: form.brandColors.map((c, j) => (j === i ? e.target.value : c)) })}
                      className="h-9 w-12 cursor-pointer rounded border border-line bg-white p-0.5"
                    />
                    <span>
                      {label}
                      <span className="block font-mono text-xs text-muted">{form.brandColors[i]}</span>
                    </span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted">The design agent will choose a palette that suits this kind of business.</p>
            )}
            <div>
              <span className="mb-1.5 flex items-baseline justify-between text-sm font-medium">
                Logo <span className="text-xs font-normal text-muted">Optional</span>
              </span>
              {logo ? (
                <div className="flex items-center gap-3 rounded-lg border border-line p-2.5">
                  <img src={logo.dataUrl} alt="Uploaded logo" className="h-10 w-auto max-w-24 object-contain" />
                  <span className="min-w-0 flex-1 truncate text-sm">{logo.name}</span>
                  <button type="button" className="btn-ghost px-2" onClick={() => setLogo(null)} aria-label="Remove logo">
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-zinc-300 px-4 py-3 text-sm text-ink-2 hover:border-brand-2">
                  <ImagePlus className="h-5 w-5 text-muted" aria-hidden="true" />
                  Upload a PNG, JPG, WebP or SVG under 1 MB. Without one, the asset agent makes a simple logo mark.
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" onChange={pickLogo} />
                </label>
              )}
            </div>
          </div>

          <div className="card space-y-5 p-6">
            <p className="label">Contact details shown on the page</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Email" optional>
                <input type="email" className="input" value={form.contact.email} onChange={(e) => setContact({ email: e.target.value })} />
              </Field>
              <Field label="Phone" optional>
                <input className="input" value={form.contact.phone} onChange={(e) => setContact({ phone: e.target.value })} />
              </Field>
              <Field label="Address" optional>
                <input className="input" value={form.contact.address} onChange={(e) => setContact({ address: e.target.value })} />
              </Field>
              <Field label="Opening hours" optional>
                <input className="input" value={form.contact.hours} onChange={(e) => setContact({ hours: e.target.value })} />
              </Field>
            </div>
          </div>

          <ErrorNote error={error} />
          <div className="flex justify-end">
            <button type="submit" className="btn-primary px-5" disabled={busy || form.name.trim().length < 2 || form.description.trim().length < 20}>
              {busy ? <Spinner /> : null} Start building <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <aside className="space-y-3 lg:sticky lg:top-6 lg:self-start">
          <p className="label">Try an example</p>
          {EXAMPLES.map((ex) => (
            <button
              key={ex.name}
              type="button"
              onClick={() => setForm({ ...empty, ...ex, contact: { ...empty.contact } })}
              className="card block w-full p-4 text-left transition hover:border-zinc-300"
            >
              <p className="text-sm font-semibold">{ex.name}</p>
              <p className="mt-1 line-clamp-2 text-xs text-muted">{ex.description}</p>
            </button>
          ))}
        </aside>
      </form>
    </div>
  );
}
