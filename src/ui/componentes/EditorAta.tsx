import { Editor, Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Table } from '@tiptap/extension-table';
import { TableCell } from '@tiptap/extension-table-cell';
import { TableHeader } from '@tiptap/extension-table-header';
import { TableRow } from '@tiptap/extension-table-row';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { celulasSemParagrafo } from '../../export/clipboard';
import { criarDebounce } from '../debounce';

export type ManipuladorEditor = {
  editor: Editor;
  obterHtml(): string;
  /** Grava já a edição pendente (se houver), sem esperar o debounce. */
  descarregar(): void;
  /** Descarta a edição pendente sem gravar. */
  cancelar(): void;
  setEditavel(editavel: boolean): void;
};

const atributo = (nome: string) => ({
  default: null,
  parseHTML: (el: HTMLElement) => el.getAttribute(nome),
  renderHTML: (attrs: Record<string, unknown>) => (attrs[nome] ? { [nome]: attrs[nome] } : {}),
});

/** O Tiptap descarta estilos inline e atributos de tabela; aqui eles são preservados para colar no SUAP. */
const PreservarFormato = Extension.create({
  name: 'preservarFormato',
  addGlobalAttributes() {
    return [
      { types: ['paragraph', 'heading', 'table', 'tableRow', 'tableCell', 'tableHeader'], attributes: { style: atributo('style') } },
      { types: ['table'], attributes: { border: atributo('border'), cellpadding: atributo('cellpadding'), cellspacing: atributo('cellspacing') } },
    ];
  },
});

export const ESPERA_SALVAR_MS = 1000;

export function EditorAta({ html, aoMudar, aoPronto }: {
  html: string;
  aoMudar(html: string): void;
  aoPronto?(m: ManipuladorEditor): void;
}) {
  const raiz = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ aoMudar, aoPronto });
  callbacks.current = { aoMudar, aoPronto };

  // O conteúdo inicial só vale na montagem: quem quiser recarregar muda a `key` do componente.
  useLayoutEffect(() => {
    const salvar = criarDebounce<string>((h) => callbacks.current.aoMudar(h), ESPERA_SALVAR_MS);
    const editor = new Editor({
      element: raiz.current!,
      extensions: [
        StarterKit,
        Table.configure({ resizable: false }),
        TableRow, TableHeader, TableCell,
        PreservarFormato,
      ],
      content: html,
      editorProps: { attributes: { class: 'editor-ata', 'aria-label': 'Texto da ata', role: 'textbox', 'aria-multiline': 'true' } },
      onUpdate: ({ editor: e }) => salvar.chamar(celulasSemParagrafo(e.getHTML())),
    });
    callbacks.current.aoPronto?.({ editor, obterHtml: () => celulasSemParagrafo(editor.getHTML()), descarregar: () => salvar.descarregar(), cancelar: () => salvar.cancelar(), setEditavel: (v) => editor.setEditable(v, false) });
    return () => {
      salvar.descarregar();
      editor.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div ref={raiz} class="editor-ata-caixa" />;
}
