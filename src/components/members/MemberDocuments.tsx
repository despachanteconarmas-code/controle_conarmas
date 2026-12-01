import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { StatusBadge } from "@/components/members/StatusBadge";
import { DocumentFileField, ViewFileButton } from "@/components/members/DocumentFileField";
import { useToast } from "@/hooks/use-toast";
import {
  addMonthsISO,
  formatDateBR,
  HuntingDocKind,
  huntingDocKinds,
  Member,
  MemberDocument,
} from "@/lib/members";
import {
  applyFileDraft,
  DbClient,
  emptyFileDraft,
  FileDraft,
  finishFileDraft,
  removeMemberFiles,
} from "@/lib/memberFiles";
import { FileBadge, Pencil, Plus, Trash2, Trees } from "lucide-react";

/** Atualiza as listas do painel depois de mexer nos documentos */
function useInvalidate(memberId: string) {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ["member", memberId] });
    queryClient.invalidateQueries({ queryKey: ["member-documents", memberId] });
    queryClient.invalidateQueries({ queryKey: ["members"] });
    queryClient.invalidateQueries({ queryKey: ["member-expirations"] });
  };
}

// =====================================================================
// CR (Exército): validade e arquivo. O nº do CR é da Conarmas.
// =====================================================================

interface CrDialogProps {
  member: Member;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client: DbClient;
  onSaved?: () => void;
}

function CrDialog({ member, open, onOpenChange, client, onSaved }: CrDialogProps) {
  const { toast } = useToast();
  const invalidate = useInvalidate(member.id);
  const [expiresAt, setExpiresAt] = useState("");
  const [fileDraft, setFileDraft] = useState<FileDraft>(emptyFileDraft);

  useEffect(() => {
    if (!open) return;
    setExpiresAt(member.cr_expires_at ?? "");
    setFileDraft(emptyFileDraft);
  }, [open, member]);

  const save = useMutation({
    mutationFn: async () => {
      const { columns, uploadedPath } = await applyFileDraft(client, member.id, "cr", "cr_", fileDraft);
      const { error } = await client
        .from("members")
        .update({ cr_expires_at: expiresAt || null, ...columns })
        .eq("id", member.id);
      if (error) {
        await removeMemberFiles(client, [uploadedPath]);
        throw error;
      }
      await finishFileDraft(client, member.cr_file_path, fileDraft);
    },
    onSuccess: () => {
      invalidate();
      toast({ title: "CR atualizado" });
      onOpenChange(false);
      onSaved?.();
    },
    onError: () => toast({ title: "Erro", description: "Não foi possível salvar o CR.", variant: "destructive" }),
  });

  const unchanged = expiresAt === (member.cr_expires_at ?? "") && !fileDraft.newFile && !fileDraft.dropExisting;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>CR (Certificado de Registro)</DialogTitle>
          <DialogDescription>
            {member.cr_number ? `CR nº ${member.cr_number}. ` : ""}Atualize a validade quando renovar e anexe o documento.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="cr-expires">Validade do CR</Label>
            <DateInput id="cr-expires" value={expiresAt} onChange={setExpiresAt} />
          </div>
          <DocumentFileField
            label="Arquivo do CR"
            prompt="Enviar PDF ou foto do CR"
            saved={member.cr_file_path ? { path: member.cr_file_path, name: member.cr_file_name, type: member.cr_file_type } : null}
            draft={fileDraft}
            onChange={setFileDraft}
            client={client}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>
            Cancelar
          </Button>
          <Button onClick={() => save.mutate()} disabled={unchanged || save.isPending}>
            {save.isPending ? (fileDraft.newFile ? "Enviando..." : "Salvando...") : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Linha do CR com situação, "Ver CR" e editar */
export function CrDocument({ member, client, onSaved }: { member: Member; client: DbClient; onSaved?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border bg-muted/30 p-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1.5">
          <p className="flex items-center gap-1.5 font-medium">
            <FileBadge className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            CR {member.cr_number ? `nº ${member.cr_number}` : "(Exército)"}
          </p>
          <StatusBadge expiresAt={member.cr_expires_at} />
          <p className="text-xs text-muted-foreground">Validade {formatDateBR(member.cr_expires_at)}</p>
          {member.cr_file_path ? (
            <ViewFileButton path={member.cr_file_path} label="Ver CR" client={client} />
          ) : (
            <p className="text-xs text-muted-foreground">Sem arquivo anexado.</p>
          )}
        </div>
        <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => setOpen(true)} aria-label="Editar CR" title="Editar CR">
          <Pencil className="h-3.5 w-3.5" />
        </Button>
      </div>
      <CrDialog member={member} open={open} onOpenChange={setOpen} client={client} onSaved={onSaved} />
    </div>
  );
}

// =====================================================================
// Documentos de caça (IBAMA): CR do IBAMA (3 meses) e CAF (6 meses)
// =====================================================================

interface HuntingDocDialogProps {
  memberId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doc?: MemberDocument | null;
  /** Tipo já escolhido ao abrir um documento novo */
  kind?: HuntingDocKind;
  client: DbClient;
  onSaved?: () => void;
}

function HuntingDocDialog({ memberId, open, onOpenChange, doc, kind: initialKind, client, onSaved }: HuntingDocDialogProps) {
  const { toast } = useToast();
  const invalidate = useInvalidate(memberId);
  const [kind, setKind] = useState<HuntingDocKind>("CR_IBAMA");
  const [number, setNumber] = useState("");
  const [issuedAt, setIssuedAt] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [expiryTouched, setExpiryTouched] = useState(false);
  const [fileDraft, setFileDraft] = useState<FileDraft>(emptyFileDraft);

  useEffect(() => {
    if (!open) return;
    setKind((doc?.kind as HuntingDocKind) ?? initialKind ?? "CR_IBAMA");
    setNumber(doc?.number ?? "");
    setIssuedAt(doc?.issued_at ?? "");
    setExpiresAt(doc?.expires_at ?? "");
    setExpiryTouched(!!doc);
    setFileDraft(emptyFileDraft);
  }, [open, doc, initialKind]);

  const months = huntingDocKinds[kind].months;
  // Enquanto a validade não for mexida à mão, ela acompanha a emissão e o tipo
  const suggest = (issued: string, k: HuntingDocKind) => {
    if (!expiryTouched && issued) setExpiresAt(addMonthsISO(issued, huntingDocKinds[k].months));
  };

  const save = useMutation({
    mutationFn: async () => {
      const { columns, uploadedPath } = await applyFileDraft(client, memberId, "ibama", "", fileDraft);
      const payload = {
        kind,
        number: number.trim() || null,
        issued_at: issuedAt || null,
        expires_at: expiresAt,
        ...columns,
      };
      const { error } = doc
        ? await client.from("member_documents").update(payload).eq("id", doc.id)
        : await client.from("member_documents").insert([{ ...payload, member_id: memberId }]);
      if (error) {
        await removeMemberFiles(client, [uploadedPath]);
        throw error;
      }
      await finishFileDraft(client, doc?.file_path, fileDraft);
    },
    onSuccess: () => {
      invalidate();
      toast({ title: doc ? "Documento atualizado" : "Documento cadastrado" });
      onOpenChange(false);
      onSaved?.();
    },
    onError: () => toast({ title: "Erro", description: "Não foi possível salvar o documento.", variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{doc ? "Editar documento de caça" : "Novo documento de caça"}</DialogTitle>
          <DialogDescription>Documentos do IBAMA de quem tem arma de caça.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Documento *</Label>
            <Select
              value={kind}
              onValueChange={(v) => {
                setKind(v as HuntingDocKind);
                suggest(issuedAt, v as HuntingDocKind);
              }}
            >
              <SelectTrigger aria-label="Tipo de documento">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(huntingDocKinds) as HuntingDocKind[]).map((k) => (
                  <SelectItem key={k} value={k}>
                    {huntingDocKinds[k].full} · vence a cada {huntingDocKinds[k].months} meses
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="hd-number">Número</Label>
            <Input id="hd-number" value={number} onChange={(e) => setNumber(e.target.value)} placeholder="opcional" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="hd-issued">Emissão</Label>
              <DateInput
                id="hd-issued"
                value={issuedAt}
                onChange={(v) => {
                  setIssuedAt(v);
                  suggest(v, kind);
                }}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="hd-expires">Validade *</Label>
              <DateInput
                id="hd-expires"
                value={expiresAt}
                onChange={(v) => {
                  setExpiresAt(v);
                  setExpiryTouched(true);
                }}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            A validade é preenchida com a emissão + {months} meses e pode ser ajustada.
          </p>
          <DocumentFileField
            label="Arquivo do documento"
            prompt="Enviar PDF ou foto do documento"
            saved={doc?.file_path ? { path: doc.file_path, name: doc.file_name, type: doc.file_type } : null}
            draft={fileDraft}
            onChange={setFileDraft}
            client={client}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>
            Cancelar
          </Button>
          <Button onClick={() => save.mutate()} disabled={!expiresAt || save.isPending}>
            {save.isPending ? (fileDraft.newFile ? "Enviando..." : "Salvando...") : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface HuntingDocumentsProps {
  memberId: string;
  documents: MemberDocument[];
  client: DbClient;
  onSaved?: () => void;
}

/**
 * Seção "Caça (IBAMA)": lista os documentos, com a observação dos prazos.
 * Quem não tem arma de caça simplesmente não cadastra nada aqui.
 */
export function HuntingDocuments({ memberId, documents, client, onSaved }: HuntingDocumentsProps) {
  const { toast } = useToast();
  const invalidate = useInvalidate(memberId);
  const [dialog, setDialog] = useState<{ open: boolean; doc?: MemberDocument | null; kind?: HuntingDocKind }>({ open: false });
  const [deleting, setDeleting] = useState<MemberDocument | null>(null);

  const remove = useMutation({
    mutationFn: async (d: MemberDocument) => {
      const { error } = await client.from("member_documents").delete().eq("id", d.id);
      if (error) throw error;
      await removeMemberFiles(client, [d.file_path]);
    },
    onSuccess: () => {
      invalidate();
      toast({ title: "Documento excluído" });
      setDeleting(null);
      onSaved?.();
    },
    onError: () => toast({ title: "Não foi possível excluir", variant: "destructive" }),
  });

  const sorted = [...documents].sort((a, b) => a.expires_at.localeCompare(b.expires_at));
  const missing = (Object.keys(huntingDocKinds) as HuntingDocKind[]).filter((k) => !documents.some((d) => d.kind === k));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-semibold">
          <Trees className="h-4 w-4 text-muted-foreground" aria-hidden />
          Caça (IBAMA)
        </p>
        <Button variant="ghost" size="sm" onClick={() => setDialog({ open: true, doc: null, kind: missing[0] })}>
          <Plus className="mr-1 h-4 w-4" /> Documento
        </Button>
      </div>

      {sorted.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum documento de caça cadastrado.</p>
      ) : (
        <div className="space-y-2">
          {sorted.map((d) => {
            const info = huntingDocKinds[d.kind as HuntingDocKind];
            return (
              <div key={d.id} className="flex items-start justify-between gap-2 rounded-lg border bg-muted/30 p-3 text-sm">
                <div className="min-w-0 space-y-1.5">
                  <p className="font-medium">
                    {info?.label ?? d.kind}
                    {d.number && <span className="font-normal text-muted-foreground"> · nº {d.number}</span>}
                  </p>
                  <StatusBadge expiresAt={d.expires_at} />
                  <p className="text-xs text-muted-foreground">
                    {d.issued_at && <>Emitido em {formatDateBR(d.issued_at)} · </>}
                    Validade {formatDateBR(d.expires_at)}
                  </p>
                  {d.file_path && <ViewFileButton path={d.file_path} label="Ver documento" client={client} />}
                </div>
                <div className="flex shrink-0">
                  <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setDialog({ open: true, doc: d })} aria-label="Editar documento" title="Editar documento">
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setDeleting(d)} aria-label="Excluir documento" title="Excluir documento">
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="rounded-md border border-dashed p-3 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">Observação para quem tem arma de caça:</span> além do CR e do CRAF
        do Exército, é preciso manter em dia os documentos do IBAMA. O CR do IBAMA vence a cada 3 meses e o CAF a cada 6
        meses. O aviso de vencimento chega antes, junto com os da filiação, CR, CRAF e GT.
      </p>

      <HuntingDocDialog
        memberId={memberId}
        open={dialog.open}
        onOpenChange={(open) => setDialog((s) => ({ ...s, open }))}
        doc={dialog.doc}
        kind={dialog.kind}
        client={client}
        onSaved={onSaved}
      />

      <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir documento?</AlertDialogTitle>
            <AlertDialogDescription>O documento e o arquivo anexado serão removidos.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                if (deleting) remove.mutate(deleting);
              }}
              disabled={remove.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
