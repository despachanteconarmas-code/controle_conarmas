-- =====================================================================
-- Documentos no app: arquivo do CR, do CRAF e documentos de caça (IBAMA)
-- =====================================================================
-- Pedido do Matheus (01/12/2026):
--   1. Além da GT, anexar o CRAF (de cada arma) e o CR, para o filiado ter
--      os documentos no app se esquecer os papéis.
--   2. Quem tem arma de caça tem documentos do IBAMA com vencimento próprio:
--      CR do IBAMA (Certificado de Regularidade do CTF, a cada 3 meses) e
--      CAF (a cada 6 meses). Entram nos vencimentos e nos avisos.
--   3. Lista de filiados mostra a situação das GTs.
--
-- Arquivos no bucket privado member-documents, pasta do filiado:
--   <member_id>/cr/..., <member_id>/craf/..., <member_id>/ibama/...
-- As políticas do bucket (pasta = filiado) já cobrem as novas pastas.

-- ---------------------------------------------------------------------
-- 1. Arquivo do CR (no cadastro) e do CRAF (na arma)
-- ---------------------------------------------------------------------
-- O filiado pode trocar o arquivo do próprio CR: protect_member_columns()
-- só barra as colunas que lista, e estas não estão lá.

ALTER TABLE public.members
  ADD COLUMN cr_file_path TEXT,
  ADD COLUMN cr_file_name TEXT,
  ADD COLUMN cr_file_type VARCHAR(100);

ALTER TABLE public.member_firearms
  ADD COLUMN craf_file_path TEXT,
  ADD COLUMN craf_file_name TEXT,
  ADD COLUMN craf_file_type VARCHAR(100);

-- ---------------------------------------------------------------------
-- 2. Documentos de caça (IBAMA)
-- ---------------------------------------------------------------------

CREATE TABLE public.member_documents (
  id          UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  member_id   UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  kind        VARCHAR(20) NOT NULL CHECK (kind IN ('CR_IBAMA', 'CAF')),
  number      VARCHAR(50),
  issued_at   DATE,
  -- Padrão: emissão + 3 meses (CR do IBAMA) ou + 6 meses (CAF)
  expires_at  DATE NOT NULL,
  file_path   TEXT,
  file_name   TEXT,
  file_type   VARCHAR(100),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by  UUID REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE INDEX idx_member_documents_member ON public.member_documents (member_id, expires_at);

CREATE TRIGGER trigger_member_documents_touch
  BEFORE INSERT OR UPDATE ON public.member_documents
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_by();

CREATE OR REPLACE FUNCTION public.default_document_expiry()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.expires_at IS NULL AND NEW.issued_at IS NOT NULL THEN
    NEW.expires_at := (NEW.issued_at + CASE NEW.kind
      WHEN 'CR_IBAMA' THEN interval '3 months'
      ELSE interval '6 months'
    END)::date;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trigger_member_documents_default_expiry
  BEFORE INSERT OR UPDATE ON public.member_documents
  FOR EACH ROW EXECUTE FUNCTION public.default_document_expiry();

ALTER TABLE public.member_documents ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Equipe tem acesso total" ON public.member_documents
  FOR ALL TO authenticated
  USING (public.is_staff()) WITH CHECK (public.is_staff());
CREATE POLICY "Filiado gerencia os próprios documentos" ON public.member_documents
  FOR ALL TO authenticated
  USING (member_id = (SELECT public.current_member_id()))
  WITH CHECK (member_id = (SELECT public.current_member_id()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.member_documents TO authenticated;
GRANT ALL ON public.member_documents TO service_role;

-- ---------------------------------------------------------------------
-- 3. Vencimentos: entram CR do IBAMA e CAF (painel, WhatsApp e push)
-- ---------------------------------------------------------------------

CREATE OR REPLACE VIEW public.member_expirations
WITH (security_invoker = true) AS
SELECT m.id AS member_id, m.member_number, m.full_name, m.phone,
       'FILIACAO'::text AS kind, NULL::uuid AS item_id,
       'Filiação'::text AS description,
       m.membership_expires_at AS expires_at,
       public.expiry_status(m.membership_expires_at) AS status
FROM public.members m
UNION ALL
SELECT m.id, m.member_number, m.full_name, m.phone,
       'CR', NULL::uuid,
       'CR ' || COALESCE(m.cr_number, ''),
       m.cr_expires_at, public.expiry_status(m.cr_expires_at)
FROM public.members m
WHERE m.cr_expires_at IS NOT NULL
UNION ALL
SELECT m.id, m.member_number, m.full_name, m.phone,
       'CRAF', f.id,
       concat_ws(' ',
         public.option_label('firearm_type', f.type),
         public.option_label('brand', f.brand),
         f.model,
         '· SIGMA ' || f.sigma_number),
       f.sigma_expires_at, public.expiry_status(f.sigma_expires_at)
FROM public.member_firearms f
JOIN public.members m ON m.id = f.member_id
WHERE f.sigma_expires_at IS NOT NULL
UNION ALL
SELECT m.id, m.member_number, m.full_name, m.phone,
       'GT', g.id,
       CASE WHEN f.id IS NULL THEN 'arma não informada → ' || g.address
            ELSE concat_ws(' ', public.option_label('firearm_type', f.type), f.model, '→', g.address)
       END,
       g.expires_at, public.expiry_status(g.expires_at)
FROM public.traffic_guides g
JOIN public.members m ON m.id = g.member_id
LEFT JOIN public.member_firearms f ON f.id = g.firearm_id
UNION ALL
SELECT m.id, m.member_number, m.full_name, m.phone,
       d.kind, d.id,
       CASE d.kind WHEN 'CR_IBAMA' THEN 'CR do IBAMA' ELSE 'CAF' END
         || COALESCE(' nº ' || NULLIF(d.number, ''), ''),
       d.expires_at, public.expiry_status(d.expires_at)
FROM public.member_documents d
JOIN public.members m ON m.id = d.member_id;

-- ---------------------------------------------------------------------
-- 4. Lista de filiados: situação das GTs
-- ---------------------------------------------------------------------
-- m.* muda de tamanho com as colunas novas, então a view é recriada.
-- guide_next_expires_at = a GT que vence primeiro (a pior situação).

DROP VIEW public.member_overview;

CREATE VIEW public.member_overview
WITH (security_invoker = true) AS
SELECT
  m.*,
  public.expiry_status(m.membership_expires_at) AS membership_status,
  public.expiry_status(m.cr_expires_at)         AS cr_status,
  (SELECT count(*) FROM public.member_firearms f WHERE f.member_id = m.id)::int
                                                AS firearm_count,
  (SELECT count(*) FROM public.traffic_guides g WHERE g.member_id = m.id)::int
                                                AS guide_count,
  (SELECT min(g.expires_at) FROM public.traffic_guides g WHERE g.member_id = m.id)
                                                AS guide_next_expires_at
FROM public.members m;

GRANT SELECT ON public.member_overview TO authenticated, service_role;
