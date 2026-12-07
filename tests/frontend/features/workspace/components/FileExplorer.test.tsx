// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createNote } from '../../../../../src/features/workspace/model/notes';
import { createNotebook } from '../../../../../src/features/workspace/model/workspace';
import FileExplorer from '../../../../../src/features/workspace/components/FileExplorer';
const props=()=>{const book=createNotebook('Ideas');const note={...createNote(book.id),title:'Primera página'};return {notes:[note],notebooks:[book],selection:null,activeNotebookId:book.id,query:'',favorites:false,onSelect:vi.fn(),onSelectNotebook:vi.fn(),onNewNote:vi.fn(),onNewNotebook:vi.fn(),onRenameNotebook:vi.fn(),onChangeNotebookIcon:vi.fn(),onDeleteNotebook:vi.fn(),onMoveNote:vi.fn()};};
it('filters by notebook and highlights the accented match in context', () => {
  const p = props();
  const other = createNotebook('Otro');
  p.notes[0].content = '<p>La reunión del martes.</p>';
  const doc = new DOMParser().parseFromString(renderToStaticMarkup(<FileExplorer {...p} query="reunion" searchNotebookId={p.notebooks[0].id} notebooks={[...p.notebooks, other]} notes={[...p.notes, { ...createNote(other.id), title: 'Reunión externa' }]} />), 'text/html');
  expect(doc.querySelectorAll('[data-search-result]')).toHaveLength(1);
  expect(doc.querySelector('mark')?.textContent).toBe('reunión');
  expect(doc.querySelector('mark')?.parentElement?.textContent).toContain('del martes');
});
describe('FileExplorer',()=>{it('shows notebooks and their editable pages',()=>{const p=props();const html=renderToStaticMarkup(<FileExplorer {...p}/>);expect(html).toContain('Ideas');expect(html).toContain('Primera página');expect(html).not.toContain('Carpeta');});it('offers creation and page actions',()=>{const html=renderToStaticMarkup(<FileExplorer {...props()}/>);expect(html).toContain('Nueva página');});});
