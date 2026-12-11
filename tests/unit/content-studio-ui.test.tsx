// @polsia:user-owned
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ apiFetch: vi.fn(), success: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/api-client', () => ({ apiFetch: mocks.apiFetch }));
vi.mock('sonner', () => ({ toast: { success: mocks.success, error: mocks.error } }));

import { AdminContentStudio } from '@/components/custom/admin/admin-content-studio';
import { CONTENT_STUDIO_DEMO } from '@/lib/business/content-studio-demo';
import {
  CONTENT_STUDIO_LIMITS,
  ContentStudioRequestSchema,
  type ContentStudioStatus,
} from '@/lib/contracts/content-studio';

const sources: ContentStudioStatus['sources'] = [
  {
    id: 'site-brand',
    title: 'Identità',
    location: 'brand.ts',
    text: 'Solco\nOgni ascolto lascia un solco.',
    kind: 'site',
  },
  {
    id: 'site-player',
    title: 'Il player',
    location: 'landing.ts',
    text: 'Musica · Radio dal vivo · Podcast',
    kind: 'site',
  },
];
let status: ContentStudioStatus;
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}
async function mount() {
  await act(async () => root.render(<AdminContentStudio />));
  await flush();
}
function button(text: string) {
  const found = [...container.querySelectorAll('button')].find((item) =>
    item.textContent?.includes(text),
  );
  if (!found) throw new Error(`Missing button: ${text}`);
  return found;
}
async function click(element: HTMLElement) {
  await act(async () => element.click());
  await flush();
}
async function field(label: string, value: string) {
  const found = [...container.querySelectorAll('label')].find((item) => item.textContent === label);
  const control = found && document.getElementById(found.htmlFor);
  if (!(control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement))
    throw new Error(`Missing field: ${label}`);
  const prototype =
    control instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(control, value);
    control.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function submit() {
  await act(async () => {
    container
      .querySelector('form')
      ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  await flush();
}

beforeEach(() => {
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  status = {
    sources,
    providers: [
      { id: 'claude', label: 'Claude', model: 'claude-sonnet-5-5', configured: false },
      { id: 'gemini', label: 'Gemini', model: 'gemini-2.5-flash', configured: true },
    ],
    limits: CONTENT_STUDIO_LIMITS,
  };
  mocks.apiFetch.mockReset().mockImplementation(async (_path, options) => {
    const data =
      options?.method === 'POST'
        ? {
            plan: { ...CONTENT_STUDIO_DEMO, title: 'La mia bozza generata' },
            provider: 'gemini',
            model: 'gemini-2.5-flash',
            sources,
          }
        : status;
    return options?.schema ? options.schema.parse(data) : data;
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

describe('Content Studio UI', () => {
  it('labels the editorial example and prevents paid submissions with no configured provider', async () => {
    status.providers = status.providers.map((item) => ({ ...item, configured: false }));
    await mount();
    expect(container.textContent).toContain('CONCEPT DI ESEMPIO');
    expect(button('Genera concept').disabled).toBe(true);
    await submit();
    expect(
      mocks.apiFetch.mock.calls.filter(([, options]) => options?.method === 'POST'),
    ).toHaveLength(0);
    expect(container.textContent).toContain('Configura Claude sul server');
  });

  it('sends only selected sources and explicitly added text to the configured chosen provider', async () => {
    await mount();
    await field('Titolo del materiale', 'Il mio progetto');
    await field(
      'Testo, descrizione o trascrizione',
      'Un nuovo brano originale descritto dal suo autore.',
    );
    await click(button('Aggiungi'));
    const checkbox = container.querySelector<HTMLInputElement>('input[type=checkbox]');
    if (!checkbox) throw new Error('Missing source checkbox');
    await click(checkbox);
    await submit();
    const call = mocks.apiFetch.mock.calls.find(([, options]) => options?.method === 'POST');
    expect(call).toBeDefined();
    const request = ContentStudioRequestSchema.parse(JSON.parse(call?.[1].body));
    expect(request.provider).toBe('gemini');
    expect(request.durationSeconds).toBe(24);
    expect(request.sourceIds).toEqual(['site-player']);
    expect(request.materials).toEqual([
      { title: 'Il mio progetto', text: 'Un nuovo brano originale descritto dal suo autore.' },
    ]);
    expect(container.textContent).toContain('BOZZA AI');
    expect(container.textContent).toContain('La mia bozza generata');
  });

  it('does not silently omit a material the user has typed but not added', async () => {
    await mount();
    await field('Titolo del materiale', 'Non ancora aggiunto');
    await submit();
    expect(container.textContent).toContain('Aggiungi il materiale alla selezione');
    expect(
      mocks.apiFetch.mock.calls.filter(([, options]) => options?.method === 'POST'),
    ).toHaveLength(0);
  });

  it('retains the previous accepted draft if a later provider response fails', async () => {
    await mount();
    await submit();
    mocks.apiFetch.mockRejectedValueOnce(
      new Error('upstream', {
        cause: { error: 'invalid_output', message: 'La risposta non supera i controlli.' },
      }),
    );
    await submit();
    expect(container.textContent).toContain('La risposta non supera i controlli.');
    expect(container.textContent).toContain('La mia bozza generata');
    expect(container.textContent).toContain('BOZZA AI');
  });

  it('supports keyboard navigation through storyboard and source evidence', async () => {
    await mount();
    const concept = button('Concept');
    await act(async () => {
      concept.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(button('Storyboard').getAttribute('aria-selected')).toBe('true');
    expect(container.querySelector('[role=tabpanel]')?.textContent).toContain('0–3 s');
    await click(button('Fonti'));
    expect(container.querySelector('[role=tabpanel]')?.textContent).toContain(
      'Musica · Radio dal vivo · Podcast',
    );
  });
});
