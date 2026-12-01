import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

/**
 * Cliente Supabase de quem está usando a tela. O painel usa o de
 * "@/integrations/supabase/client"; o app do filiado usa o próprio
 * (carteira/src/supabase.ts), que guarda a sessão em outra chave.
 */
export type DbClient = SupabaseClient<Database>;

/** Bucket privado dos documentos do filiado (pasta <member_id>/...) */
export const DOCS_BUCKET = "member-documents";
export const MEMBER_FILE_ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif";
export const MEMBER_FILE_MAX_MB = 10;

/** Subpasta de cada tipo de documento dentro da pasta do filiado */
export type DocFolder = "gt" | "cr" | "craf" | "ibama";

/** Arquivo salvo, como fica nas colunas *_file_path/_name/_type */
export interface StoredFile {
  path: string;
  name: string | null;
  type: string | null;
}

const ALLOWED = MEMBER_FILE_ACCEPT.split(",");

/** Mensagem de erro, ou null se o arquivo pode ser enviado */
export function validateMemberFile(file: File): string | null {
  if (file.type && !ALLOWED.includes(file.type)) return "Envie um PDF ou uma foto (JPG, PNG, WebP ou HEIC).";
  if (file.size > MEMBER_FILE_MAX_MB * 1024 * 1024) return `O arquivo passa de ${MEMBER_FILE_MAX_MB} MB.`;
  return null;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

export const isImageFile = (type?: string | null, name?: string | null) =>
  (type ?? "").startsWith("image/") || /\.(jpe?g|png|webp|heic|heif)$/i.test(name ?? "");

export async function uploadMemberFile(client: DbClient, memberId: string, folder: DocFolder, file: File): Promise<StoredFile> {
  const ext = (file.name.split(".").pop() || "").toLowerCase().replace(/[^a-z0-9]/g, "") || "pdf";
  const path = `${memberId}/${folder}/${crypto.randomUUID()}.${ext}`;
  const { error } = await client.storage.from(DOCS_BUCKET).upload(path, file, {
    contentType: file.type || undefined,
  });
  if (error) throw error;
  return { path, name: file.name, type: file.type || null };
}

/** Apaga arquivos do bucket sem travar a tela se falhar (sobra órfão, não quebra nada) */
export async function removeMemberFiles(client: DbClient, paths: (string | null | undefined)[]) {
  const list = paths.filter((p): p is string => !!p);
  if (list.length === 0) return;
  const { error } = await client.storage.from(DOCS_BUCKET).remove(list);
  if (error) console.warn("Não foi possível apagar o arquivo", error);
}

/**
 * Abre o arquivo numa aba nova. A aba é aberta antes da espera para o
 * navegador (inclusive o app instalado no iPhone) não bloquear como pop-up.
 */
export async function openMemberFile(client: DbClient, path: string) {
  const tab = window.open("", "_blank");
  try {
    const { data, error } = await client.storage.from(DOCS_BUCKET).createSignedUrl(path, 600);
    if (error || !data) throw error ?? new Error("sem link");
    if (tab) tab.location.href = data.signedUrl;
    else window.location.href = data.signedUrl;
  } catch (e) {
    tab?.close();
    throw e;
  }
}

// ---------------------------------------------------------------------
// Rascunho do campo de arquivo de um formulário: arquivo novo escolhido
// agora, ou remoção do que já estava salvo. Ao salvar, applyFileDraft
// envia o novo e devolve as colunas a gravar; depois de gravar,
// finishFileDraft apaga o antigo (ou, se a gravação falhou, o novo).
// ---------------------------------------------------------------------

export interface FileDraft {
  newFile: File | null;
  dropExisting: boolean;
}

export const emptyFileDraft: FileDraft = { newFile: null, dropExisting: false };

/** Colunas de arquivo com prefixo: "" -> file_path, "cr_" -> cr_file_path */
export function fileColumns(prefix: string, f: StoredFile | null) {
  return {
    [`${prefix}file_path`]: f?.path ?? null,
    [`${prefix}file_name`]: f?.name ?? null,
    [`${prefix}file_type`]: f?.type ?? null,
  } as Record<string, string | null>;
}

/**
 * Envia o arquivo novo (se houver). Devolve as colunas a gravar (vazio se o
 * arquivo não mudou) e o caminho enviado, para desfazer se a gravação falhar.
 */
export async function applyFileDraft(
  client: DbClient,
  memberId: string,
  folder: DocFolder,
  prefix: string,
  draft: FileDraft,
) {
  if (draft.newFile) {
    const uploaded = await uploadMemberFile(client, memberId, folder, draft.newFile);
    return { columns: fileColumns(prefix, uploaded), uploadedPath: uploaded.path };
  }
  if (draft.dropExisting) return { columns: fileColumns(prefix, null), uploadedPath: null };
  return { columns: {} as Record<string, string | null>, uploadedPath: null };
}

/** Depois de gravar: o arquivo antigo sai se foi trocado ou removido */
export async function finishFileDraft(client: DbClient, oldPath: string | null | undefined, draft: FileDraft) {
  if (oldPath && (draft.newFile || draft.dropExisting)) await removeMemberFiles(client, [oldPath]);
}
