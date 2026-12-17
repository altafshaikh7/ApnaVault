import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, describe } from 'vitest';
import { progress } from '../src/services/completion';
import { Checklist } from '../src/pages/Checklist';
import { DocumentTools } from '../src/pages/DocumentTools';
import { Activity, Bin, Shared } from '../src/pages/VaultPages';
import type { DocumentItem } from '../src/types/document';

const render = (component: React.ReactNode) =>
  renderToStaticMarkup(<MemoryRouter>{component}</MemoryRouter>);
describe('Vault components', () => {
  it('excludes non-applicable rows and counts expired rows as incomplete', () => {
    expect(progress([{ status: 'Not applicable' }]).percent).toBeNull();
    expect(
      progress(
        ['Uploaded', 'Expiring soon', 'Expired', 'Missing', 'Not applicable'].map((status) => ({
          status,
        })),
      ),
    ).toEqual({ total: 4, done: 2, soon: 1, missing: 1, expired: 1, percent: 50 });
  });
  it.each(['owner', 'edit', 'view'] as const)('limits %s controls', (level) => {
    const doc: DocumentItem = {
      id: '123',
      level,
      title: 'Test',
      category: 'other',
      tags: [],
      fileName: 'test.pdf',
      fileSize: 42,
      mimeType: 'application/pdf',
      isArchived: false,
      createdAt: '',
      updatedAt: '',
    };
    const html = render(<DocumentTools doc={doc} refresh={async () => {}} />);
    expect(html.includes('Upload version')).toBe(level !== 'view');
    expect(html.includes('Edit details')).toBe(level !== 'view');
    expect(html.includes('>Share<')).toBe(level === 'owner');
  });
  it('renders pending views without inventing data', () => {
    for (const Page of [Activity, Shared, Bin, Checklist]) expect(render(<Page />)).toContain('Loading');
  });
});
