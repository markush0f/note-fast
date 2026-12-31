// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createNote } from '../../../../../src/features/workspace/model/notes';
import { createNotebook } from '../../../../../src/features/workspace/model/workspace';
import FileExplorer from '../../../../../src/features/workspace/components/FileExplorer';
(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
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
describe('FileExplorer',()=>{it('shows notebooks and their editable pages',()=>{const p=props();const html=renderToStaticMarkup(<FileExplorer {...p}/>);expect(html).toContain('Ideas');expect(html).toContain('Primera página');expect(html).not.toContain('Carpeta');});it('offers creation and page actions',()=>{const html=renderToStaticMarkup(<FileExplorer {...props()}/>);expect(html).toContain('Nueva página');});it('opens a three-dots actions menu on pages for rename, duplicate, favorite and delete',async()=>{
  const p=props();
  const onRenameNote=vi.fn(), onDuplicateNote=vi.fn(), onToggleFavorite=vi.fn(), onDeleteNote=vi.fn();
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  try{
    await act(async()=>root.render(createElement(FileExplorer,{...p,onRenameNote,onDuplicateNote,onToggleFavorite,onDeleteNote})));
    const menuTrigger=host.querySelector<HTMLButtonElement>('[aria-label="Acciones de Primera página"]')!;
    expect(menuTrigger).not.toBeNull();
    await act(async()=>{ menuTrigger.click(); });
    const menu=document.querySelector('[role="menu"]')!;
    expect(menu).not.toBeNull();
    expect(menu.textContent).toContain('Renombrar');
    expect(menu.textContent).toContain('Duplicar');
    expect(menu.textContent).toContain('Eliminar');

    // Clicking the trigger again toggles the menu closed
    await act(async()=>{ menuTrigger.click(); });
    expect(document.querySelector('[role="menu"]')).toBeNull();

    // Re-open menu and delete
    await act(async()=>{ menuTrigger.click(); });
    const item=(label:string)=>[...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(el=>el.textContent?.includes(label))!;
    await act(async()=>item('Eliminar').click());
    expect(onDeleteNote).toHaveBeenCalledWith(p.notes[0].id);

    // Re-open menu and test inline rename
    await act(async()=>{ menuTrigger.click(); });
    await act(async()=>item('Renombrar').click());
    const input=host.querySelector<HTMLInputElement>('[aria-label="Nuevo título de la página"]')!;
    expect(input).not.toBeNull();
    await act(async()=>{
      const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!;
      setter.call(input,'Título editado');
      input.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await act(async()=>{ input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); });
    expect(onRenameNote).toHaveBeenCalledWith(p.notes[0].id,'Título editado');
  }finally{
    await act(async()=>root.unmount());host.remove();
  }
});});
