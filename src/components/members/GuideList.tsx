import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/members/StatusBadge";
import { useToast } from "@/hooks/use-toast";
import { supabase as panelClient } from "@/integrations/supabase/client";
import { formatDateBR, TrafficGuide } from "@/lib/members";
import { DbClient, openMemberFile } from "@/lib/memberFiles";
import { Copy, MapPin, Paperclip, Pencil, Trash2 } from "lucide-react";

interface GuideListProps {
  guides: TrafficGuide[];
  onEdit: (g: TrafficGuide) => void;
  onDuplicate: (g: TrafficGuide) => void;
  onDelete: (g: TrafficGuide) => void;
  emptyText?: string;
  /** Cliente com a sessão de quem usa a tela. No app do filiado, o da carteira. */
  client?: DbClient;
}

/** GTs de uma arma, uma por endereço, da que vence primeiro */
export function GuideList({ guides, onEdit, onDuplicate, onDelete, emptyText = "Nenhuma GT cadastrada.", client }: GuideListProps) {
  const { toast } = useToast();
  if (guides.length === 0) return <p className="text-sm text-muted-foreground">{emptyText}</p>;

  const view = (path: string) =>
    openMemberFile(client ?? panelClient, path).catch(() =>
      toast({ title: "Não foi possível abrir o arquivo", variant: "destructive" }),
    );

  const sorted = [...guides].sort((a, b) => a.expires_at.localeCompare(b.expires_at));
  return (
    <div className="space-y-2">
      {sorted.map((g) => (
        <div key={g.id} className="flex items-start justify-between gap-2 rounded-lg border bg-muted/30 p-3 text-sm">
          <div className="min-w-0 space-y-1.5">
            <p className="flex items-start gap-1.5 font-medium">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="break-words">{g.address}</span>
            </p>
            <StatusBadge expiresAt={g.expires_at} />
            <p className="text-xs text-muted-foreground">
              {g.guide_number && <>Nº {g.guide_number} · </>}
              {g.issued_at && <>Emitida em {formatDateBR(g.issued_at)} · </>}
              Validade {formatDateBR(g.expires_at)}
            </p>
            {g.file_path && (
              <Button variant="outline" size="sm" className="h-7 gap-1.5 px-2.5 text-xs" onClick={() => view(g.file_path!)}>
                <Paperclip className="h-3.5 w-3.5" aria-hidden />
                Ver guia
              </Button>
            )}
          </div>
          <div className="flex shrink-0">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={() => onDuplicate(g)}
              aria-label="Duplicar GT para outro endereço"
              title="Duplicar para outro endereço"
            >
              <Copy className="h-3.5 w-3.5" />
            </Button>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => onEdit(g)} aria-label="Editar GT" title="Editar GT">
              <Pencil className="h-3.5 w-3.5" />
            </Button>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => onDelete(g)} aria-label="Excluir GT" title="Excluir GT">
              <Trash2 className="h-3.5 w-3.5 text-destructive" />
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
