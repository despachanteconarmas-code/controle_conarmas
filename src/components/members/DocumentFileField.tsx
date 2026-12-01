import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  DbClient,
  FileDraft,
  formatFileSize,
  isImageFile,
  MEMBER_FILE_ACCEPT,
  MEMBER_FILE_MAX_MB,
  openMemberFile,
  StoredFile,
  validateMemberFile,
} from "@/lib/memberFiles";
import { Eye, FileText, Image as ImageIcon, Upload, X } from "lucide-react";

interface DocumentFileFieldProps {
  /** Rótulo do campo, ex.: "Arquivo do CRAF" */
  label: string;
  /** Texto do botão vazio, ex.: "Enviar PDF ou foto do CRAF" */
  prompt: string;
  /** Arquivo já salvo (null se não tem) */
  saved: StoredFile | null;
  draft: FileDraft;
  onChange: (draft: FileDraft) => void;
  client: DbClient;
}

/** Campo de anexo (PDF ou foto) usado na GT, no CRAF, no CR e nos documentos do IBAMA */
export function DocumentFileField({ label, prompt, saved, draft, onChange, client }: DocumentFileFieldProps) {
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);

  const pick = (file: File | undefined) => {
    if (!file) return;
    const problem = validateMemberFile(file);
    if (problem) {
      toast({ title: "Arquivo inválido", description: problem, variant: "destructive" });
      return;
    }
    onChange({ newFile: file, dropExisting: draft.dropExisting });
  };

  const savedShown = saved && !draft.dropExisting ? saved : null;
  const shown = draft.newFile
    ? { name: draft.newFile.name, type: draft.newFile.type, detail: formatFileSize(draft.newFile.size) }
    : savedShown
      ? { name: savedShown.name || "Arquivo", type: savedShown.type, detail: "Arquivo salvo" }
      : null;
  const FileIcon = shown && isImageFile(shown.type, shown.name) ? ImageIcon : FileText;

  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <input
        ref={input}
        type="file"
        accept={MEMBER_FILE_ACCEPT}
        className="hidden"
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {shown ? (
        <div className="flex items-center gap-3 rounded-lg border bg-muted/30 p-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
            <FileIcon className="h-5 w-5" aria-hidden />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{shown.name}</p>
            <p className="text-xs text-muted-foreground">{shown.detail}</p>
          </div>
          {savedShown && !draft.newFile && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              title="Ver arquivo"
              aria-label="Ver arquivo"
              onClick={() =>
                openMemberFile(client, savedShown.path).catch(() =>
                  toast({ title: "Não foi possível abrir o arquivo", variant: "destructive" }),
                )
              }
            >
              <Eye className="h-4 w-4" />
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()}>
            Trocar
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            title="Remover arquivo"
            aria-label="Remover arquivo"
            onClick={() =>
              draft.newFile
                ? onChange({ newFile: null, dropExisting: draft.dropExisting })
                : onChange({ newFile: null, dropExisting: true })
            }
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            pick(e.dataTransfer.files?.[0]);
          }}
          className={cn(
            "flex w-full flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed px-4 py-5 text-center transition-colors",
            "hover:border-primary/60 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            dragActive ? "border-primary bg-primary/5" : "border-muted-foreground/25",
          )}
        >
          <Upload className="mb-1 h-6 w-6 text-muted-foreground" aria-hidden />
          <span className="text-sm font-medium">{prompt}</span>
          <span className="text-xs text-muted-foreground">
            Opcional · PDF, JPG, PNG ou HEIC · até {MEMBER_FILE_MAX_MB} MB
          </span>
        </button>
      )}
    </div>
  );
}

/** Botão pequeno "Ver CRAF", "Ver guia"... que abre o arquivo salvo */
export function ViewFileButton({ path, label, client }: { path: string; label: string; client: DbClient }) {
  const { toast } = useToast();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-7 gap-1.5 px-2.5 text-xs"
      onClick={() =>
        openMemberFile(client, path).catch(() => toast({ title: "Não foi possível abrir o arquivo", variant: "destructive" }))
      }
    >
      <FileText className="h-3.5 w-3.5" aria-hidden />
      {label}
    </Button>
  );
}
