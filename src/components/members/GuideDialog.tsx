import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase as panelClient } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { addMonthsISO, GUIDE_VALIDITY_MONTHS, TrafficGuide } from "@/lib/members";
import { applyFileDraft, DbClient, emptyFileDraft, FileDraft, finishFileDraft, removeMemberFiles } from "@/lib/memberFiles";
import { DocumentFileField } from "@/components/members/DocumentFileField";
import { Copy } from "lucide-react";

export interface GuideFirearmOption {
  id: string;
  label: string;
}

interface GuideDialogProps {
  memberId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Armas do filiado, para escolher de qual é a GT */
  firearms: GuideFirearmOption[];
  /** Arma já escolhida ao abrir (botão "+ GT" dentro da arma) */
  firearmId?: string | null;
  /** GT que está sendo editada */
  guide?: TrafficGuide | null;
  /** Duplicar: nova GT com os dados desta, para só trocar o endereço */
  copyFrom?: TrafficGuide | null;
  /** Todas as GTs do filiado (para o título "2º endereço") */
  allGuides?: TrafficGuide[];
  /** Cliente com a sessão de quem usa a tela. No app do filiado, o da carteira. */
  client?: DbClient;
  onSaved?: () => void;
}

/**
 * GT de uma arma, para um endereço. Arma com dois endereços tem duas GTs;
 * "Duplicar" copia tudo e deixa o endereço pronto para trocar.
 */
export function GuideDialog({
  memberId,
  open,
  onOpenChange,
  firearms,
  firearmId,
  guide,
  copyFrom,
  allGuides = [],
  client,
  onSaved,
}: GuideDialogProps) {
  const supabase = client ?? panelClient;
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const addressRef = useRef<HTMLTextAreaElement>(null);
  const [firearm, setFirearm] = useState("");
  const [address, setAddress] = useState("");
  const [number, setNumber] = useState("");
  const [issuedAt, setIssuedAt] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  // Enquanto a validade não for mexida à mão, ela acompanha a emissão
  const [expiryTouched, setExpiryTouched] = useState(false);
  // Arquivo: novo escolhido agora, ou remoção do que já estava salvo
  const [fileDraft, setFileDraft] = useState<FileDraft>(emptyFileDraft);

  useEffect(() => {
    if (!open) return;
    const base = guide ?? copyFrom ?? null;
    setFirearm(base?.firearm_id ?? firearmId ?? (firearms.length === 1 ? firearms[0].id : ""));
    setAddress(base?.address ?? "");
    setNumber(base?.guide_number ?? "");
    setIssuedAt(base?.issued_at ?? "");
    setExpiresAt(base?.expires_at ?? "");
    setExpiryTouched(!!base);
    setFileDraft(emptyFileDraft);
    // Duplicar: o endereço já vem selecionado, é só digitar o novo
    if (copyFrom) {
      setTimeout(() => {
        addressRef.current?.focus();
        addressRef.current?.select();
      }, 50);
    }
    // Só ao abrir: "firearms" muda a cada render do pai e apagaria o que foi digitado
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, guide, copyFrom, firearmId]);

  const onIssuedChange = (value: string) => {
    setIssuedAt(value);
    if (!expiryTouched && value) setExpiresAt(addMonthsISO(value, GUIDE_VALIDITY_MONTHS));
  };

  const save = useMutation({
    mutationFn: async () => {
      const { columns, uploadedPath } = await applyFileDraft(supabase, memberId, "gt", "", fileDraft);
      const payload = {
        firearm_id: firearm,
        address: address.trim(),
        guide_number: number.trim() || null,
        issued_at: issuedAt || null,
        expires_at: expiresAt,
        ...columns,
      };
      const { error } = guide
        ? await supabase.from("traffic_guides").update(payload).eq("id", guide.id)
        : await supabase.from("traffic_guides").insert([{ ...payload, member_id: memberId }]);
      if (error) {
        // Não deixa arquivo solto no bucket se a GT não foi salva
        await removeMemberFiles(supabase, [uploadedPath]);
        throw error;
      }
      // Trocou ou removeu: apaga o arquivo antigo
      await finishFileDraft(supabase, guide?.file_path, fileDraft);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["member-guides", memberId] });
      queryClient.invalidateQueries({ queryKey: ["member-expirations"] });
      toast({ title: guide ? "GT atualizada" : copyFrom ? "GT duplicada" : "GT cadastrada" });
      onOpenChange(false);
      onSaved?.();
    },
    onError: () => {
      toast({ title: "Erro", description: "Não foi possível salvar a GT.", variant: "destructive" });
    },
  });

  // Quantas GTs a arma escolhida já tem, para o título "2º endereço"
  const sameFirearm = allGuides.filter((g) => g.firearm_id === firearm && g.id !== guide?.id).length;
  const firearmLabel = firearms.find((f) => f.id === firearm)?.label;
  const title = guide
    ? "Editar Guia de Tráfego"
    : copyFrom
      ? "Duplicar GT"
      : sameFirearm > 0
        ? `Nova GT (${sameFirearm + 1}º endereço)`
        : "Nova Guia de Tráfego";
  const description = copyFrom
    ? "Os dados da GT foram copiados. Troque o endereço e ajuste o que for diferente."
    : "Uma GT para cada endereço. Arma com dois endereços tem duas GTs.";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {copyFrom && <Copy className="h-4 w-4 text-primary" aria-hidden />}
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Arma *</Label>
            <Select value={firearm || undefined} onValueChange={setFirearm}>
              <SelectTrigger aria-label="Arma da GT">
                <SelectValue placeholder="Escolha a arma" />
              </SelectTrigger>
              <SelectContent>
                {firearms.map((f) => (
                  <SelectItem key={f.id} value={f.id}>
                    {f.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {firearms.length === 0 && (
              <p className="text-xs text-destructive">Cadastre a arma primeiro para lançar a GT dela.</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="gt-address">Endereço *</Label>
            <Textarea
              id="gt-address"
              ref={addressRef}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Endereço que consta na GT"
              rows={2}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="gt-number">Nº da GT</Label>
            <Input id="gt-number" value={number} onChange={(e) => setNumber(e.target.value)} placeholder="opcional" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="gt-issued">Emissão</Label>
              <DateInput id="gt-issued" value={issuedAt} onChange={onIssuedChange} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="gt-expires">Validade *</Label>
              <DateInput
                id="gt-expires"
                value={expiresAt}
                onChange={(v) => {
                  setExpiresAt(v);
                  setExpiryTouched(true);
                }}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            A validade é preenchida com a emissão + {GUIDE_VALIDITY_MONTHS} meses e pode ser ajustada.
          </p>

          <div className="space-y-2">
            <DocumentFileField
              label="Arquivo da guia"
              prompt="Enviar PDF ou foto da guia"
              saved={guide?.file_path ? { path: guide.file_path, name: guide.file_name, type: guide.file_type } : null}
              draft={fileDraft}
              onChange={setFileDraft}
              client={supabase}
            />
            {copyFrom?.file_path && !fileDraft.newFile && (
              <p className="text-xs text-muted-foreground">O arquivo não é copiado: anexe o da GT deste endereço.</p>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>
            Cancelar
          </Button>
          <Button
            onClick={() => save.mutate()}
            disabled={!firearm || !address.trim() || !expiresAt || save.isPending}
            title={firearmLabel ? `GT da ${firearmLabel}` : undefined}
          >
            {save.isPending ? (fileDraft.newFile ? "Enviando..." : "Salvando...") : "Salvar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
