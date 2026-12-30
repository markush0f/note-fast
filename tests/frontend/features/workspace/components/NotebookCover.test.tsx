// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import NotebookCover from '../../../../../src/features/workspace/components/NotebookCover';
import { blockHTML, newSpreadsheet } from '../../../../../src/features/editor/blocks/note-blocks';
import { createNote } from '../../../../../src/features/workspace/model/notes';
import { createNotebook } from '../../../../../src/features/workspace/model/workspace';
(globalThis as Record<string,unknown>).IS_REACT_ACT_ENVIRONMENT=true;
it('shows an editable notebook cover with favorites and pages',async()=>{const notebook=createNotebook('Proyectos');const note={...createNote(notebook.id),title:'Ideas para el viaje',favorite:true};const host=document.createElement('div');document.body.append(host);const root=createRoot(host);const onChange=vi.fn(),onOpenNote=vi.fn(),onNewNote=vi.fn();try{await act(async()=>root.render(createElement(NotebookCover,{notebook,notes:[note],onChange,onOpenNote,onNewNote})));expect(host.querySelector('[aria-label="Portada del cuaderno Proyectos"]')).not.toBeNull();expect(host.textContent).toContain('Favoritas');expect(host.textContent).toContain('Páginas de este cuaderno');await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Cambiar icono del cuaderno"]')!.click());expect(document.querySelector('[role="dialog"]')).not.toBeNull();await act(async()=>[...document.querySelectorAll('button')].find(button=>button.textContent==='Cancelar')!.click());await act(async()=>[...host.querySelectorAll('button')].find(button=>button.textContent?.includes(note.title))!.click());expect(onOpenNote).toHaveBeenCalledWith(note);await act(async()=>[...host.querySelectorAll('button')].find(button=>button.textContent?.includes('Nueva página'))!.click());expect(onNewNote).toHaveBeenCalledOnce();}finally{await act(async()=>root.unmount());host.remove();}});
it('shows a clear empty notebook prompt',async()=>{const host=document.createElement('div');document.body.append(host);const root=createRoot(host);try{await act(async()=>root.render(createElement(NotebookCover,{notebook:createNotebook('Vacío'),notes:[],onChange:vi.fn(),onOpenNote:vi.fn(),onNewNote:vi.fn()})));expect(host.textContent).toContain('Este cuaderno aún está vacío');}finally{await act(async()=>root.unmount());host.remove();}});
it('renders continue-working previews, pending tasks and customizable widgets',async()=>{
  localStorage.clear();
  const notebook=createNotebook('Producto');
  const other=createNotebook('Personal');
  const sheet=newSpreadsheet();
  sheet.preview={sheetName:'Q1',rows:[['Concepto','Importe'],['Infra','240€']]};
  const leadNote={
    ...createNote(notebook.id),
    title:'Presupuesto Q1',
    content:`<p>Seguimiento mensual de costes.</p>${blockHTML('spreadsheet',sheet)}<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><label><input type="checkbox"></label><div><p>Validar facturas</p></div></li></ul>`,
  };
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  const onOpenNote=vi.fn(),onSelectNotebook=vi.fn();
  try{
    await act(async()=>root.render(createElement(NotebookCover,{
      notebook,
      notes:[leadNote],
      allNotebooks:[notebook,other],
      allNotes:[leadNote],
      onChange:vi.fn(),
      onOpenNote,
      onNewNote:vi.fn(),
      onSelectNotebook,
    })));
    expect(host.textContent).toContain('Continuar trabajando');
    expect(host.textContent).toContain('Validar facturas');
    expect(host.textContent).toContain('240€');
    expect(host.textContent).toContain('Otros cuadernos');
    await act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent?.includes('Personal'))!.click());
    expect(onSelectNotebook).toHaveBeenCalledWith(other.id);
    await act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent?.includes('Widgets'))!.click());
    const tasksToggle=[...host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')][1];
    expect(host.querySelector('#cover-tasks')).not.toBeNull();
    await act(async()=>tasksToggle.click());
    expect(host.querySelector('#cover-tasks')).toBeNull();
  }finally{
    await act(async()=>root.unmount());host.remove();localStorage.clear();
  }
});
